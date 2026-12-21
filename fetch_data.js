const fs = require('fs');

const API_SPORTS_KEY = process.env.API_FOOTBALL_KEY || '';
const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_KEY || '';

// 12 ลีกหลัก + 8 รายการบอลถ้วย/นอกลีก (รวม 20 รายการฟุตบอล)
const FOOTBALL_COMPETITIONS = [
  // ลีกหลัก
  { name: 'Premier League', fdCode: 'PL', afId: 39, isCup: false },
  { name: 'La Liga', fdCode: 'PD', afId: 140, isCup: false },
  { name: 'Serie A', fdCode: 'SA', afId: 135, isCup: false },
  { name: 'Bundesliga', fdCode: 'BL1', afId: 78, isCup: false },
  { name: 'Ligue 1', fdCode: 'FL1', afId: 61, isCup: false },
  { name: 'Eredivisie', fdCode: 'DED', afId: 88, isCup: false },
  { name: 'Primeira Liga', fdCode: 'PPL', afId: 94, isCup: false },
  { name: 'Championship', fdCode: 'ELC', afId: 40, isCup: false },
  { name: 'Brasileirão Série A', fdCode: 'BSA', afId: 71, isCup: false },
  { name: 'Thai League 1', fdCode: '', afId: 296, isCup: false },
  { name: 'J1 League', fdCode: '', afId: 98, isCup: false },
  // นอกลีก / บอลถ้วยยุโรปและในประเทศ
  { name: 'UEFA Champions League', fdCode: 'CL', afId: 2, isCup: true },
  { name: 'UEFA Europa League', fdCode: '', afId: 3, isCup: true },
  { name: 'UEFA Conference League', fdCode: '', afId: 848, isCup: true },
  { name: 'FA Cup', fdCode: '', afId: 45, isCup: true },
  { name: 'Carabao Cup', fdCode: '', afId: 48, isCup: true },
  { name: 'Copa del Rey', fdCode: '', afId: 143, isCup: true },
  { name: 'DFB-Pokal', fdCode: '', afId: 81, isCup: true },
  { name: 'Coppa Italia', fdCode: '', afId: 137, isCup: true },
  { name: 'Coupe de France', fdCode: '', afId: 66, isCup: true }
];

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function fetchAllSports() {
  const today = new Date().toISOString().split('T')[0];

  // โหลด data.json เดิมเพื่อ "สะสม" ประวัติแมตช์ไม่ให้หาย (ไม่เปลืองโควตา)
  let existing = {
    updatedAt: '',
    football: { matches: [], standings: {}, teams: {}, teamHistory: {} },
    basketball: { matches: [] },
    volleyball: { matches: [] },
    snooker: { matches: [] }
  };

  if (fs.existsSync('data.json')) {
    try {
      const raw = JSON.parse(fs.readFileSync('data.json', 'utf8'));
      if (raw.football) existing = raw;
      else if (raw.matches) {
        // แปลงโครงสร้างเก่าให้เข้ากับโครงสร้างใหม่
        existing.football.matches = raw.matches || [];
        existing.football.standings = raw.standings || {};
        existing.football.teams = raw.teams || {};
        existing.football.teamHistory = raw.teamHistory || {};
      }
    } catch (e) {
      console.log('Could not parse existing data.json, starting fresh.');
    }
  }

  const result = {
    updatedAt: new Date().toISOString(),
    football: {
      matches: existing.football.matches || [],
      standings: existing.football.standings || {},
      teams: existing.football.teams || {},
      teamHistory: existing.football.teamHistory || {}
    },
    basketball: { matches: existing.basketball.matches || [] },
    volleyball: { matches: existing.volleyball.matches || [] },
    snooker: { matches: existing.snooker.matches || [] }
  };

  // =========================================================
  // 1. FOOTBALL (API-Football: สะสมแมตช์วันนี้ + บอลถ้วย/นอกลีก)
  // =========================================================
  if (API_SPORTS_KEY) {
    try {
      const targetIds = FOOTBALL_COMPETITIONS.map(l => l.afId).filter(Boolean);
      const cupIds = new Set(FOOTBALL_COMPETITIONS.filter(l => l.isCup).map(l => l.afId));
      const data = await fetchJson(`https://v3.football.api-sports.io/fixtures?date=${today}`, {
        'x-apisports-key': API_SPORTS_KEY
      });

      if (data.response && data.response.length > 0) {
        const matchMap = new Map();
        result.football.matches.forEach(m => matchMap.set(m.id, m));

        const filtered = data.response.filter(m => targetIds.includes(m.league.id));
        for (const m of filtered) {
          const mid = `af-${m.fixture.id}`;
          const prev = matchMap.get(mid) || {};
          const entry = {
            id: mid,
            source: 'API-Football',
            league: m.league.name,
            isOutOfLeague: cupIds.has(m.league.id),
            status: m.fixture.status.short,
            elapsed: m.fixture.status.elapsed,
            home: m.teams.home.name,
            homeLogo: m.teams.home.logo || '',
            away: m.teams.away.name,
            awayLogo: m.teams.away.logo || '',
            homeScore: m.goals.home ?? '-',
            awayScore: m.goals.away ?? '-',
            htHome: m.score?.halftime?.home ?? '-',
            htAway: m.score?.halftime?.away ?? '-',
            date: m.fixture.date,
            // เก็บสถิติ/เหตุการณ์/รายชื่อผู้เล่นเดิมไว้ถ้ามี
            stats: prev.stats || null,
            events: prev.events || [],
            lineups: prev.lineups || null
          };
          matchMap.set(mid, entry);

          // สะสมเข้า teamHistory อัตโนมัติเมื่อจบเกมหรือกำลังแข่ง
          if (['FT', 'AET', 'PEN'].includes(entry.status)) {
            [entry.home, entry.away].forEach(tn => {
              if (!result.football.teamHistory[tn]) result.football.teamHistory[tn] = [];
              const hist = result.football.teamHistory[tn];
              if (!hist.find(h => h.id === entry.id)) {
                hist.unshift({
                  id: entry.id,
                  date: entry.date,
                  competition: entry.league,
                  isOutOfLeague: entry.isOutOfLeague,
                  home: entry.home,
                  away: entry.away,
                  homeScore: entry.homeScore,
                  awayScore: entry.awayScore,
                  htHome: entry.htHome,
                  htAway: entry.htAway,
                  stats: entry.stats,
                  events: entry.events,
                  lineups: entry.lineups
                });
                if (hist.length > 30) hist.pop();
              }
            });
          }
        }
        result.football.matches = Array.from(matchMap.values())
          .sort((a, b) => new Date(b.date) - new Date(a.date))
          .slice(0, 60);
      }
    } catch (e) {
      console.error('API-Football Error:', e.message);
    }

    // 2. BASKETBALL (API-Basketball - ใช้ API-Sports Key เดียวกันได้ถ้าเปิดใช้งาน)
    try {
      const bData = await fetchJson(`https://v1.basketball.api-sports.io/games?date=${today}`, {
        'x-apisports-key': API_SPORTS_KEY
      });
      if (bData.response && bData.response.length > 0) {
        result.basketball.matches = bData.response.slice(0, 25).map(g => ({
          id: `bk-${g.id}`,
          league: g.league?.name || 'Basketball',
          status: g.status?.short || 'NS',
          date: g.date,
          home: g.teams?.home?.name || 'Home',
          away: g.teams?.away?.name || 'Away',
          homeLogo: g.teams?.home?.logo || '',
          awayLogo: g.teams?.away?.logo || '',
          homeScore: g.scores?.home?.total ?? '-',
          awayScore: g.scores?.away?.total ?? '-',
          quarters: {
            q1: `${g.scores?.home?.quarter_1 ?? '-'}-${g.scores?.away?.quarter_1 ?? '-'}`,
            q2: `${g.scores?.home?.quarter_2 ?? '-'}-${g.scores?.away?.quarter_2 ?? '-'}`,
            q3: `${g.scores?.home?.quarter_3 ?? '-'}-${g.scores?.away?.quarter_3 ?? '-'}`,
            q4: `${g.scores?.home?.quarter_4 ?? '-'}-${g.scores?.away?.quarter_4 ?? '-'}`
          }
        }));
      }
    } catch (e) {
      console.log('API-Basketball skipped/limit:', e.message);
    }

    // 3. VOLLEYBALL (API-Volleyball - ใช้ API-Sports Key เดียวกันได้ถ้าเปิดใช้งาน)
    try {
      const vData = await fetchJson(`https://v1.volleyball.api-sports.io/games?date=${today}`, {
        'x-apisports-key': API_SPORTS_KEY
      });
      if (vData.response && vData.response.length > 0) {
        result.volleyball.matches = vData.response.slice(0, 25).map(g => ({
          id: `vb-${g.id}`,
          league: g.league?.name || 'Volleyball',
          status: g.status?.short || 'NS',
          date: g.date,
          home: g.teams?.home?.name || 'Home',
          away: g.teams?.away?.name || 'Away',
          homeLogo: g.teams?.home?.logo || '',
          awayLogo: g.teams?.away?.logo || '',
          homeScore: g.scores?.home ?? '-',
          awayScore: g.scores?.away ?? '-',
          sets: g.periods ? Object.keys(g.periods).map(k => `${g.periods[k]?.home ?? '-'}-${g.periods[k]?.away ?? '-'}`) : []
        }));
      }
    } catch (e) {
      console.log('API-Volleyball skipped/limit:', e.message);
    }
  } else {
    console.log('Skipping API-Sports (no API_FOOTBALL_KEY set)');
  }

  // =========================================================
  // 4. FOOTBALL-DATA.ORG (ตารางคะแนน + ประวัติย้อนหลัง 10 ลีก)
  // =========================================================
  if (FOOTBALL_DATA_KEY) {
    const fdLeagues = FOOTBALL_COMPETITIONS.filter(l => l.fdCode);
    for (const league of fdLeagues) {
      try {
        const stJson = await fetchJson(`https://api.football-data.org/v4/competitions/${league.fdCode}/standings`, {
          'X-Auth-Token': FOOTBALL_DATA_KEY
        });
        if (stJson.standings && stJson.standings[0]) {
          result.football.standings[league.name] = stJson.standings[0].table.map(row => {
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
            result.football.teams[teamName] = teamObj;
            return teamObj;
          });
        }
        await sleep(6500);
      } catch (e) {
        console.error(`football-data (${league.fdCode}) Error:`, e.message);
      }
    }
  }

  fs.writeFileSync('data.json', JSON.stringify(result, null, 2));
  console.log('Saved data.json (Multi-Sport + Accumulated History)!');
}

fetchAllSports();
