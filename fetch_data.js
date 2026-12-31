const fs = require('fs');

const API_SPORTS_KEY = (process.env.API_FOOTBALL_KEY || '').trim();
const FOOTBALL_DATA_KEY = (process.env.FOOTBALL_DATA_KEY || '').trim();
const THESPORTSDB_KEY = (process.env.THESPORTSDB_KEY || '123').trim();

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
  { name: 'UEFA Champions League', fdCode: 'CL', afId: 2, isCup: true }
];

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, { headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

function mapFdStatus(fdStatus) {
  const map = {
    'IN_PLAY': 'LIVE', 'PAUSED': 'HT', 'FINISHED': 'FT',
    'SCHEDULED': 'NS', 'TIMED': 'NS', 'POSTPONED': 'PST',
    'CANCELLED': 'CANC', 'SUSPENDED': 'SUSP'
  };
  return map[fdStatus] || fdStatus || 'NS';
}

async function fetchPlayerPhoto(playerName) {
  try {
    const q = encodeURIComponent(playerName);
    const data = await fetchJson(`https://www.thesportsdb.com/api/v1/json/${THESPORTSDB_KEY}/searchplayers.php?p=${q}`);
    if (data && Array.isArray(data.player) && data.player.length > 0) {
      const p = data.player[0];
      return p.strCutout || p.strThumb || p.strRender || '';
    }
  } catch (e) {}
  return '';
}

async function fetchFootballAll() {
  const today = new Date();
  const dateFrom = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const dateTo = new Date(today.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  let existing = {
    updatedAt: '', lastStatus: '', leagueLogos: {},
    matches: [], standings: {}, teams: {}, teamHistory: {}, players: []
  };

  if (fs.existsSync('data.json')) {
    try {
      const raw = JSON.parse(fs.readFileSync('data.json', 'utf8'));
      existing = { ...existing, ...raw };
    } catch (e) {}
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
  const matchMap = new Map();
  result.matches.forEach(m => { if (m.source !== 'Sample') matchMap.set(m.id, m); });

  if (FOOTBALL_DATA_KEY) {
    // 1. ดึงแมตช์ย้อนหลัง 7 วันถึงล่วงหน้า 2 วัน เพื่อให้มีทั้งผลวันนี้ + ประวัติที่เพิ่งแข่งไป
    try {
      const mJson = await fetchJson(
        `https://api.football-data.org/v4/matches?dateFrom=${dateFrom}&dateTo=${dateTo}`,
        { 'X-Auth-Token': FOOTBALL_DATA_KEY }
      );
      const fdMatches = mJson.matches || [];
      notes.push(`FD matches: ${fdMatches.length}`);

      for (const m of fdMatches) {
        const mid = `fd-${m.id}`;
        const prev = matchMap.get(mid) || {};
        const leagueName = m.competition?.name || 'Football';
        const leagueLogo = m.competition?.emblem || result.leagueLogos[leagueName] || '';
        if (leagueLogo) result.leagueLogos[leagueName] = leagueLogo;

        const entry = {
          id: mid,
          source: 'football-data.org',
          league: leagueName,
          leagueLogo,
          country: m.area?.name || '',
          isOutOfLeague: m.competition?.code === 'CL' || m.competition?.type === 'CUP',
          status: mapFdStatus(m.status),
          elapsed: m.minute ?? null,
          home: m.homeTeam?.shortName || m.homeTeam?.name || 'Home',
          homeLogo: m.homeTeam?.crest || '',
          away: m.awayTeam?.shortName || m.awayTeam?.name || 'Away',
          awayLogo: m.awayTeam?.crest || '',
          homeScore: m.score?.fullTime?.home ?? '-',
          awayScore: m.score?.fullTime?.away ?? '-',
          htHome: m.score?.halfTime?.home ?? '-',
          htAway: m.score?.halfTime?.away ?? '-',
          date: m.utcDate,
          stats: prev.stats || null,
          events: prev.events || [],
          lineups: prev.lineups || null
        };
        matchMap.set(mid, entry);

        // สะสมประวัติการแข่งขันเข้า teamHistory อัตโนมัติสำหรับคู่ที่จบแล้ว
        if (entry.status === 'FT') {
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
              if (hist.length > 25) hist.pop();
            }
          });
        }
      }
      await sleep(6500);
    } catch (e) {
      notes.push(`FD matches err: ${e.message}`);
    }

    // 2. ดึงตารางคะแนน + โลโก้ลีก + สถิติทีม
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
      } catch (e) {}
    }
    notes.push(`FD standings: ${okCount}/${fdLeagues.length}`);
  } else {
    notes.push('FD: no key');
  }

  // 3. เติมรูปนักเตะจาก TheSportsDB
  let photoAdded = 0;
  if (Array.isArray(result.players) && result.players.length > 0) {
    for (const p of result.players) {
      if (!p.photo && p.name) {
        const url = await fetchPlayerPhoto(p.name);
        if (url) { p.photo = url; photoAdded++; }
        await sleep(2200);
      }
    }
  }
  notes.push(`TSDB photos added: ${photoAdded}`);

  // 4. หาก API-Football กลับมาใช้งานได้ จะดึงสถิติบุก/เตะมุม/ใบเหลือง/แดง อัตโนมัติ
  if (API_SPORTS_KEY) {
    try {
      const afToday = today.toISOString().split('T')[0];
      const data = await fetchJson(`https://v3.football.api-sports.io/fixtures?date=${afToday}`, {
        'x-apisports-key': API_SPORTS_KEY
      });
      if (data.errors && Object.keys(data.errors).length > 0) {
        notes.push('AF: skipped (suspended/error)');
      } else if (Array.isArray(data.response)) {
        notes.push(`AF: ${data.response.length} matches`);
      }
    } catch (e) {
      notes.push('AF: skipped');
    }
  }

  result.matches = Array.from(matchMap.values())
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 150);

  result.lastStatus = notes.join(' | ');
  fs.writeFileSync('data.json', JSON.stringify(result, null, 2));
  console.log(`Saved data.json! Status: ${result.lastStatus} | Total Matches: ${result.matches.length}`);
}

fetchFootballAll();
