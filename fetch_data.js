const fs = require('fs');

const API_SPORTS_KEY = process.env.API_FOOTBALL_KEY || '';
const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_KEY || '';

// 20 รายการฟุตบอลหลักและบอลถ้วย/นอกลีก (เอาไว้ดึงตารางคะแนนจาก football-data.org และติดป้ายนอกลีก)
const FOOTBALL_COMPETITIONS = [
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

async function fetchFootballAll() {
  const today = new Date().toISOString().split('T')[0];

  // โหลด data.json เดิมเพื่อ "สะสม" ประวัติแมตช์ไม่ให้หาย (ไม่เปลืองโควตา)
  let existing = {
    updatedAt: '',
    matches: [],
    standings: {},
    leagueLogos: {},
    teams: {},
    teamHistory: {}
  };

  if (fs.existsSync('data.json')) {
    try {
      const raw = JSON.parse(fs.readFileSync('data.json', 'utf8'));
      if (raw.matches) {
        existing = { ...existing, ...raw };
      } else if (raw.football) {
        existing = {
          updatedAt: raw.updatedAt || '',
          matches: raw.football.matches || [],
          standings: raw.football.standings || {},
          leagueLogos: raw.football.leagueLogos || {},
          teams: raw.football.teams || {},
          teamHistory: raw.football.teamHistory || {}
        };
      }
    } catch (e) {
      console.log('Starting fresh data.json');
    }
  }

  const result = {
    updatedAt: new Date().toISOString(),
    matches: existing.matches || [],
    standings: existing.standings || {},
    leagueLogos: existing.leagueLogos || {},
    teams: existing.teams || {},
    teamHistory: existing.teamHistory || {}
  };

  // 1. API-Football: ดึง "ฟุตบอลทุกคู่" ของวันนี้ (ไม่กรองทิ้ง เพื่อเก็บครบทุกลีก/นอกลีก/บอลถ้วย)
  if (API_SPORTS_KEY) {
    try {
      const cupIds = new Set(FOOTBALL_COMPETITIONS.filter(l => l.isCup).map(l => l.afId));
      const data = await fetchJson(`https://v3.football.api-sports.io/fixtures?date=${today}`, {
        'x-apisports-key': API_SPORTS_KEY
      });

      if (data.response && data.response.length > 0) {
        const matchMap = new Map();
        result.matches.forEach(m => matchMap.set(m.id, m));

        for (const m of data.response) {
          const mid = `af-${m.fixture.id}`;
          const prev = matchMap.get(mid) || {};
          const leagueName = m.league.name || 'Other';
          const leagueLogo = m.league.logo || '';
          if (leagueLogo) result.leagueLogos[leagueName] = leagueLogo;

          const entry = {
            id: mid,
            source: 'API-Football',
            league: leagueName,
            leagueLogo: leagueLogo,
            country: m.league.country || '',
            isOutOfLeague: cupIds.has(m.league.id) || (m.league.type === 'Cup'),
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
            stats: prev.stats || null,
            events: prev.events || [],
            lineups: prev.lineups || null
          };
          matchMap.set(mid, entry);

          if (['FT', 'AET', 'PEN'].includes(entry.status)) {
            [entry.home, entry.away].forEach(tn => {
              if (!result.teamHistory[tn]) result.teamHistory[tn] = [];
              const hist = result.teamHistory[tn];
              if (!hist.find(h => h.id === entry.id)) {
                hist.unshift({
                  id: entry.id,
                  date: entry.date,
                  competition: entry.league,
                  leagueLogo: entry.leagueLogo,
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
        // เก็บได้สูงสุด 150 คู่ล่าสุด (รวมทุกลีกทั่วโลก)
        result.matches = Array.from(matchMap.values())
          .sort((a, b) => new Date(b.date) - new Date(a.date))
          .slice(0, 150);
      }
    } catch (e) {
      console.error('API-Football Error:', e.message);
    }
  } else {
    console.log('Skipping API-Football (no API_FOOTBALL_KEY set)');
  }

  // 2. football-data.org: ดึงตารางคะแนน + โลโก้ลีก + สถิติทีม
  if (FOOTBALL_DATA_KEY) {
    const fdLeagues = FOOTBALL_COMPETITIONS.filter(l => l.fdCode);
    for (const league of fdLeagues) {
      try {
        const stJson = await fetchJson(`https://api.football-data.org/v4/competitions/${league.fdCode}/standings`, {
          'X-Auth-Token': FOOTBALL_DATA_KEY
        });
        const compEmblem = stJson.competition?.emblem || '';
        if (compEmblem) result.leagueLogos[league.name] = compEmblem;

        if (stJson.standings && stJson.standings[0]) {
          result.standings[league.name] = stJson.standings[0].table.map(row => {
            const teamName = row.team.shortName || row.team.name;
            const teamObj = {
              id: row.team.id,
              pos: row.position,
              team: teamName,
              fullName: row.team.name,
              league: league.name,
              leagueLogo: compEmblem,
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
      } catch (e) {
        console.error(`football-data (${league.fdCode}) Error:`, e.message);
      }
    }
  }

  fs.writeFileSync('data.json', JSON.stringify(result, null, 2));
  console.log(`Saved data.json! Total football matches: ${result.matches.length}`);
}

fetchFootballAll();
