# MJ LiveScore (GitHub Pages + GitHub Actions)

ชุดไฟล์สำเร็จรูปสำหรับทำเว็บดูผลบอลสดและตารางคะแนน 6 ลีกหลัก โดยใช้ **GitHub Actions** ดึงข้อมูลอัตโนมัติทุก 30 นาที และแสดงผลผ่าน **GitHub Pages** ฟรี 100%

## โครงสร้างไฟล์
- `index.html` — หน้าเว็บแสดงผล (อ่านจาก `data.json`)
- `fetch_data.js` — สคริปต์ดึงข้อมูลรวม API-Football และ football-data.org
- `data.json` — ข้อมูลเริ่มต้น (GitHub Actions จะอัปเดตไฟล์นี้ให้อัตโนมัติ)
- `.github/workflows/update.yml` — ตัวตั้งเวลารันอัตโนมัติทุก 30 นาที

## วิธีติดตั้งบน GitHub
1. สร้าง Repository ใหม่บน GitHub (เช่น `mj-livescore`)
2. แตกไฟล์ ZIP นี้ แล้วอัปโหลดไฟล์ทั้งหมด (รวมถึงโฟลเดอร์ `.github`) ขึ้นไปที่ Branch `main`
3. ไปที่ **Settings** → **Secrets and variables** → **Actions** → กด **New repository secret** เพิ่ม 2 ตัว:
   - `API_FOOTBALL_KEY` (จาก api-sports.io)
   - `FOOTBALL_DATA_KEY` (จาก football-data.org)
4. ไปที่ **Settings** → **Pages** → เลือก Source เป็น **Deploy from a branch** → Branch `main` → กด **Save**
5. ไปที่แท็บ **Actions** → กด **Update Football Data** → กด **Run workflow** เพื่อทดสอบรันครั้งแรก
