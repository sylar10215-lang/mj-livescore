const fs = require('fs');

// ดึง API Keys จาก GitHub Secrets (ปลอดภัย ไม่โชว์ในโค้ด)
const API_FOOTBALL_KEY = process.env.API_FOOTBALL_KEY || '';
const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_KEY || '';

// ตั้งค่า 6 ลีกหลัก (Mapping ID ระหว่าง football-data.org กับ API-Football)
const LEAGUES = [
  { name: 'Premier League', fdCode: 'PL', afId: 39 },
  { name: 'La Liga', fdCode: 'PD', afId: 140 },
  { name: 'Serie A', fdCode: 'SA', afId: 135 },
  { name: 'Bundesliga', fdCode: 'BL1', afId: 78 },
  { name: 'Ligue 1', fdCode: 'FL1', afId: 61 },
  { name: 'UEFA Champions League', fdCode: 'CL', afId: 2 }
];

async function fetchHybridData() {
  const result = {
    updatedAt: new Date().toISOString(),
    matches: [],
    standings: {}
  };

  // 1. ดึงผลสดจาก API-Football (ถ้าใส่ Key ไว้)
  if (API_FOOTBALL_KEY) {
    try {
      const liveRes = await fetch('https://v3.football.api-sports.io/fixtures?live=all', {
        headers: { 'x-apisports-key': API_FOOTBALL_KEY }
      });
      const liveJson = await liveRes.json();
      const targetIds = LEAGUES.map(l => l.afId);

      if (liveJson.response) {
        const filteredLive = liveJson.response.filter(m => targetIds.includes(m.league.id));
        filteredLive.forEach(m => {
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
            homeScore: m.goals.home ?? 0,
            awayScore: m.goals.away ?? 0,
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

  // 2. ดึงตารางคะแนนจาก football-data.org (ถ้าใส่ Key ไว้)
  if (FOOTBALL_DATA_KEY) {
    for (const league of LEAGUES) {
      try {
        const stRes = await fetch(`https://api.football-data.org/v4/competitions/${league.fdCode}/standings`, {
          headers: { 'X-Auth-Token': FOOTBALL_DATA_KEY }
        });
        const stJson = await stRes.json();
        if (stJson.standings && stJson.standings[0]) {
          result.standings[league.name] = stJson.standings[0].table.slice(0, 12).map(row => ({
            pos: row.position,
            team: row.team.shortName || row.team.name,
            crest: row.team.crest,
            played: row.playedGames,
            won: row.won,
            draw: row.draw,
            lost: row.lost,
            pts: row.points
          }));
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

  // 3. Fallback: ถ้าไม่มีข้อมูลเลย (เช่น ยังไม่ได้ใส่ Key) ให้เก็บไฟล์เดิมไว้หรือใส่ข้อมูลตัวอย่าง
  if (result.matches.length === 0 && Object.keys(result.standings).length === 0) {
    if (fs.existsSync('data.json')) {
      console.log('No new API data fetched; keeping existing data.json');
      return;
    }
  }

  fs.writeFileSync('data.json', JSON.stringify(result, null, 2));
  console.log('Saved data.json successfully!');
}

fetchHybridData();
