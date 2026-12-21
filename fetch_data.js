const fs = require('fs');

const API_FOOTBALL_KEY = process.env.API_FOOTBALL_KEY || '';
const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_KEY || '';

// 12 ลีกหลักทั่วโลก
const LEAGUES = [
  { name: 'Premier League', fdCode: 'PL', afId: 39 },
  { name: 'La Liga', fdCode: 'PD', afId: 140 },
  { name: 'Serie A', fdCode: 'SA', afId: 135 },
  { name: 'Bundesliga', fdCode: 'BL1', afId: 78 },
  { name: 'Ligue 1', fdCode: 'FL1', afId: 61 },
  { name: 'UEFA Champions League', fdCode: 'CL', afId: 2 },
  { name: 'Eredivisie', fdCode: 'DED', afId: 88 },
  { name: 'Primeira Liga', fdCode: 'PPL', afId: 94 },
  { name: 'Championship', fdCode: 'ELC', afId: 40 },
  { name: 'Brasileirão Série A', fdCode: 'BSA', afId: 71 },
  { name: 'Thai League 1', fdCode: '', afId: 296 },
  { name: 'J1 League', fdCode: '', afId: 98 }
];

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchHybridData() {
  const today = new Date().toISOString().split('T')[0];
  const result = {
    updatedAt: new Date().toISOString(),
    matches: [],
    standings: {},
    teams: {},
    teamHistory: {} // ประวัติการแข่งขันของแต่ละทีม (รวมทุกรายการ/นอกลีก)
  };

  // 1. ดึงผลสด + ตารางบอลวันนี้จาก API-Football (ดึงทุกรายการที่มีแข่ง)
  if (API_FOOTBALL_KEY) {
    try {
      const targetIds = LEAGUES.map(l => l.afId).filter(Boolean);
      const res = await fetch(`https://v3.football.api-sports.io/fixtures?date=${today}`, {
        headers: { 'x-apisports-key': API_FOOTBALL_KEY }
      });
      const json = await res.json();
      if (json.response) {
        const filtered = json.response.filter(m => targetIds.includes(m.league.id));
        filtered.forEach(m => {
          result.matches.push({
            id: `af-${m.fixture.id}`,
            source: 'API-Football',
            league: m.league.name,
            status: m.fixture.status.short,
            elapsed: m.fixture.status.elapsed,
            home: m.teams.home.name,
            homeLogo: m.teams.home.logo,
            away: m.teams.away.name,
            awayLogo: m.teams.away.logo,
            homeScore: m.goals.home ?? '-',
            awayScore: m.goals.away ?? '-',
            date: m.fixture.date
          });
        });
      }
    } catch (e) {
      console.error('API-Football Error:', e.message);
    }
  } else {
    console.log('Skipping API-Football (no API_FOOTBALL_KEY set)');
  }

  // 2. ดึงตารางคะแนน + ประวัติการแข่งขันรายทีม (รวมบอลถ้วย/นอกลีก) จาก football-data.org
  if (FOOTBALL_DATA_KEY) {
    const fdLeagues = LEAGUES.filter(l => l.fdCode);
    for (const league of fdLeagues) {
      try {
        // ดึงตารางคะแนน
        const stRes = await fetch(`https://api.football-data.org/v4/competitions/${league.fdCode}/standings`, {
          headers: { 'X-Auth-Token': FOOTBALL_DATA_KEY }
        });
        const stJson = await stRes.json();
        if (stJson.standings && stJson.standings[0]) {
          result.standings[league.name] = stJson.standings[0].table.map(row => {
            const teamName = row.team.shortName || row.team.name;
            const teamObj = {
              id: row.team.id,
              pos: row.position,
              team: teamName,
              fullName: row.team.name,
              league: league.name,
              crest: row.team.crest || '',
              played: row.playedGames,
              won: row.won,
              draw: row.draw,
              lost: row.lost,
              gf: row.goalsFor,
              ga: row.goalsAgainst,
              gd: row.goalDifference,
              pts: row.points,
              form: row.form || ''
            };
            result.teams[teamName] = teamObj;
            return teamObj;
          });
        }
        await sleep(6500);

        // ดึงประวัติผลการแข่งขันที่ผ่านมาในลีกนี้ (FINISHED) เพื่อเก็บสถิติย้อนหลังให้ทุกทีม
        const mRes = await fetch(`https://api.football-data.org/v4/competitions/${league.fdCode}/matches?status=FINISHED`, {
          headers: { 'X-Auth-Token': FOOTBALL_DATA_KEY }
        });
        const mJson = await mRes.json();
        if (mJson.matches) {
          mJson.matches.forEach(m => {
            const hName = m.homeTeam.shortName || m.homeTeam.name;
            const aName = m.awayTeam.shortName || m.awayTeam.name;
            const hScore = m.score.fullTime.home ?? 0;
            const aScore = m.score.fullTime.away ?? 0;
            const matchRecord = {
              id: m.id,
              date: m.utcDate,
              competition: m.competition?.name || league.name,
              isOutOfLeague: false,
              home: hName,
              away: aName,
              homeScore: hScore,
              awayScore: aScore,
              htHome: m.score.halfTime?.home ?? '-',
              htAway: m.score.halfTime?.away ?? '-',
              round: m.matchday ? `นัดที่ ${m.matchday}` : (m.stage || '')
            };
            if (!result.teamHistory[hName]) result.teamHistory[hName] = [];
            if (!result.teamHistory[aName]) result.teamHistory[aName] = [];
            result.teamHistory[hName].push(matchRecord);
            result.teamHistory[aName].push(matchRecord);
          });
        }
        await sleep(6500);
      } catch (e) {
        console.error(`football-data (${league.fdCode}) Error:`, e.message);
      }
    }

    // 3. จัดเรียงประวัติของแต่ละทีมจากใหม่ไปเก่า และเช็กคู่ที่เจอกัน "นอกลีก" (เช่น เจอกันใน UCL)
    Object.keys(result.teamHistory).forEach(teamName => {
      const teamLeague = result.teams[teamName]?.league || '';
      const uniqueMap = new Map();
      result.teamHistory[teamName].forEach(rec => {
        if (!uniqueMap.has(rec.id)) {
          uniqueMap.set(rec.id, {
            ...rec,
            isOutOfLeague: teamLeague ? (rec.competition !== teamLeague) : false
          });
        }
      });
      result.teamHistory[teamName] = Array.from(uniqueMap.values())
        .sort((a, b) => new Date(b.date) - new Date(a.date))
        .slice(0, 25); // เก็บล่าสุด 25 นัดต่อทีม เพื่อไม่ให้ data.json ใหญ่เกินไป
    });
  } else {
    console.log('Skipping football-data.org (no FOOTBALL_DATA_KEY set)');
  }

  if (result.matches.length === 0 && Object.keys(result.standings).length === 0) {
    if (fs.existsSync('data.json')) {
      console.log('No new API data fetched; keeping existing data.json');
      return;
    }
  }

  fs.writeFileSync('data.json', JSON.stringify(result, null, 2));
  console.log(`Saved data.json! Matches: ${result.matches.length}, Teams with history: ${Object.keys(result.teamHistory).length}`);
}

fetchHybridData();
