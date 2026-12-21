const fs = require('fs');

const API_SPORTS_KEY = (process.env.API_FOOTBALL_KEY || '').trim();
const FOOTBALL_DATA_KEY = (process.env.FOOTBALL_DATA_KEY || '').trim();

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
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  return JSON.parse(text);
}

async function fetchFootballAll() {
  const today = new Date().toISOString().split('T')[0];

  let existing = {
    updatedAt: '',
    lastStatus: '',
    leagueLogos: {},
    matches: [],
    standings: {},
    teams: {},
    teamHistory: {},
    players: []
  };

  if (fs.existsSync('data.json')) {
    try {
      const raw = JSON.parse(fs.readFileSync('data.json', 'utf8'));
      existing = { ...existing, ...raw };
    } catch (e) {
      console.log('Could not parse existing data.json, starting fresh.');
    }
  }

  const result = {
    updatedAt: new Date().toISOString(),
    lastStatus: 'OK',
    leagueLogos: existing.leagueLogos || {},
    matches: existing.matches || [],
    standings: existing.standings || {},
    teams: existing.teams || {},
    teamHistory: existing.teamHistory || {},
    players: existing.players || []
  };

  const notes = [];

  // 1. API-Football (ดึงฟุตบอลทุกคู่ของวันนี้ พร้อมตรวจสอบ data.errors)
  if (API_SPORTS_KEY) {
    try {
      const cupIds = new Set(FOOTBALL_COMPETITIONS.filter(l => l.isCup).map(l => l.afId));
      const data = await fetchJson(`https://v3.football.api-sports.io/fixtures?date=${today}`, {
        'x-apisports-key': API_SPORTS_KEY
      });

      if (data.errors && Object.keys(data.errors).length > 0) {
        const errMsg = JSON.stringify(data.errors);
        console.error('API-Football returned errors:', errMsg);
        notes.push(`API-Football error: ${errMsg}`);
      } else if (Array.isArray(data.response)) {
        console.log(`API-Football fetched ${data.response.length} matches for ${today}`);
        notes.push(`AF: ${data.response.length} matches`);

        if (data.response.length > 0) {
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
              leagueLogo,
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
          }

          result.matches = Array.from(matchMap.values())
            .sort((a, b) => new Date(b.date) - new Date(a.date))
            .slice(0, 150);
        }
      }
    } catch (e) {
      console.error('API-Football Error:', e.message);
      notes.push(`AF exception: ${e.message}`);
    }
  } else {
    console.log('Skipping API-Football (API_FOOTBALL_KEY is empty)');
    notes.push('AF: no key');
  }

  // 2. football-data.org (ดึงตารางคะแนน + โลโก้ลีก เฉพาะลีกที่แผนฟรีรองรับ)
  if (FOOTBALL_DATA_KEY) {
    const fdLeagues = FOOTBALL_COMPETITIONS.filter(l => l.fdCode);
    let okCount = 0;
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
          okCount++;
        }
        await sleep(6500);
      } catch (e) {
        console.error(`football-data (${league.fdCode}) Error:`, e.message);
      }
    }
    notes.push(`FD: ${okCount}/${fdLeagues.length} leagues`);
  } else {
    console.log('Skipping football-data.org (FOOTBALL_DATA_KEY is empty)');
    notes.push('FD: no key');
  }

  result.lastStatus = notes.join(' | ');
  fs.writeFileSync('data.json', JSON.stringify(result, null, 2));
  console.log(`Saved data.json! Status: ${result.lastStatus} | Matches: ${result.matches.length}`);
}

fetchFootballAll();
