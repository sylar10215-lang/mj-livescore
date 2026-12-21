const fs = require('fs');

const API_FOOTBALL_KEY = process.env.API_FOOTBALL_KEY || '';
const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_KEY || '';

// 12 ลีกหลักทั่วโลก (รองรับครบทั้ง football-data.org ฟรี และ API-Football)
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

async function fetchHybridData() {
  const today = new Date().toISOString().split('T')[0];
  const result = {
    updatedAt: new Date().toISOString(),
    matches: [],
    standings: {},
    teams: {} // เก็บสถิติรายทีม: แข่ง/ชนะ/เสมอ/แพ้/ได้/เสีย/ผลต่าง/แต้ม/ฟอร์ม
  };

  // 1. ดึงผลสด + ตารางบอลวันนี้จาก API-Football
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

  // 2. ดึงตารางคะแนน + สถิติรายทีมจาก football-data.org (10 ลีกที่มี fdCode)
  if (FOOTBALL_DATA_KEY) {
    const fdLeagues = LEAGUES.filter(l => l.fdCode);
    for (const league of fdLeagues) {
      try {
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
        // หน่วงเวลา 6.5 วินาทีกันติด Limit 10 ครั้ง/นาที ของ football-data.org
        await new Promise(r => setTimeout(r, 6500));
      } catch (e) {
        console.error(`football-data (${league.fdCode}) Error:`, e.message);
      }
    }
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
  console.log(`Saved data.json! Matches: ${result.matches.length}, Leagues: ${Object.keys(result.standings).length}`);
}

fetchHybridData();
