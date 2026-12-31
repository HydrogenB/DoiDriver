# DoiDriver-ขับดอย Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ต่อยอด GPS logger เดิมให้บันทึก ดูภูมิประเทศ เตือน เล่นย้อนหลัง และแชร์จากเครื่องจริงผ่าน 48 เรื่อง 144 เกณฑ์

**Architecture:** ใช้ React และ TypeScript ชุดเดียวบนเว็บและแอป Capacitor กฎร่วมทำงานกับ IndexedDB บนเว็บและบริการ native ที่เขียน SQLite บนมือถือแม้ WebView พัก

**Tech Stack:** MapLibre GL JS 5.24.2, React, TypeScript, Capacitor, Kotlin, Swift, Node test runner, Playwright

**Spec:** [ADD](../specs/2026-12-31-doidriver-architecture-design.md) · [PRD](../specs/2026-12-31-doidriver-phase-1-design.md) · [เกณฑ์ A/B/C](2026-12-31-doidriver-phase-1.md) · [Builder Review](../reviews/2026-12-31-doidriver-architecture-review.md)

## Global Constraints

- O22 รับงานด้วยเครื่องจริง รหัส 01–46, 48–49 รวม 144 ข้อ พัก 47A/B/C ขึ้นร้านภายหลัง Android Auto และ OBD อยู่นอกเฟส
- เว็บมือถือ เว็บคอม iOS และ Android ใช้หน้าขับและฟีเจอร์เดิมร่วมกัน ไม่มี Studio แยก ไม่มี backend เพิ่ม ฟรีตลอดไป ไม่มีโฆษณา
- เริ่มและหยุดโดยผู้ใช้ เก็บทุกจุดที่ผ่านการกรอง แยกการลดจุดวาดออกจากข้อมูลจริง ห้ามอัปโหลดทริป เฟรม หรือไฟล์เพื่อประมวลผล
- แบบ C เป็นวิดีโอโปร่งใสไฟล์เดียว เลือกเฉพาะวิดีโอแล้วห้ามได้ ZIP หรือชุดภาพ เมื่อเลือกข้อมูลดิบด้วยจึงรวมหลายไฟล์เป็น ZIP จบที่ไฟล์ส่งออก
- ใช้ค่าทดลองตาม PRD จนมีผลวัด ห้ามลด 4K เงียบ ๆ ห้ามอ้างว่าผ่านจากการตรวจ codec อย่างเดียว ตัวเลือกไลบรารีและ appId ทดสอบเป็นข้อเสนอทางวิศวกรรม

## Review Focus

1. T03 แท็บเก่ากลับมาหลังผู้เขียนเปลี่ยน ต้องเขียนจุดย้อนหลังไม่ได้
2. T04 WebView เปิดซ้ำหลังล็อกจอ ต้องไม่สร้างผู้เขียนซ้อน
3. T05 ตัวเข้ารหัสสร้างไฟล์ได้แต่ทิ้ง alpha ต้องตรวจพบจากพิกเซลหลังถอดรหัส
4. T06 มีรุ่นเว็บใหม่ระหว่างทริป ต้องไม่ผสมไฟล์คนละรุ่น
5. T13 ZIP แจ้งขนาดน้อยกว่าข้อมูลจริง ต้องหยุดก่อนเต็มพื้นที่และรักษาคลังเดิม

---

## ลำดับและโครงสร้างไฟล์

ทำในรีโปเดิม เริ่มด้วย `npm ci`, `npm test` และ `npm run build` เก็บผลเดิมของ test/trip.test.js และภาพจอก่อนเปลี่ยน ตรวจ git status ก่อนทุก commit แยกงานที่มีอยู่ ห้ามเพิ่มประวัติสนทนาหรือพิกัดจริงเข้า Git

| ช่วง | ขอบเขตและไฟล์หลัก | ต้องได้ก่อนเดินต่อ |
|---|---|---|
| T01–03 | public/ และ build.mjs → src/Drive.tsx, core/, storage/, recorder/ ใต้ src | จอเดิมบันทึกและกู้ทริปได้ |
| T04–05 | android/, ios/, src/media/ | ตรวจ G1 และ G2 ด้วยข้อมูลควบคุมก่อนผูกฟีเจอร์จริง หากไม่ผ่านให้แก้พอร์ตที่ติดและบันทึกข้อจำกัดก่อนรับงานส่วนนั้น |
| T06–11 | src/map/, src/areas/, data/, scripts/, src/core/ | ทดสอบเตือนสองพื้นที่ทั้งเปิดจอและล็อกจอ |
| T12–15 | src/history/, src/archive/, src/media/ | เปิดทริปข้ามเครื่องและเรนเดอร์ซ้ำแบบออฟไลน์ |
| T16 | README.md, docs/qa/, scripts/ | ตรวจหลักฐานจริงรายเกณฑ์ |

## สัญญาระหว่างงาน

ใช้ [ตารางจับคู่ 144 เกณฑ์กับ 16 งาน](2026-12-31-doidriver-coverage.csv) เป็นบัญชีเกณฑ์อ้างอิงของ T16 โดยแยกผลทดสอบออกจากไฟล์นี้ T05 ตรวจความเป็นไปได้ของ 43 ก่อน แล้วตรวจ 43B ซ้ำเมื่อ T15 ต่อฉากจริงครบ

- T01 กำหนด Snapshot และ DriveProps ใน src/Drive.tsx ส่วน T02 เป็นเจ้าของชนิดข้อมูลโดเมนใน src/core/model.ts รวม Metrics และ State เก็บสถานะสะสมกับเฉพาะจุดล่าสุดที่ต้องใช้คำนวณ ส่งจุดที่รับให้ storage ทันทีโดยไม่คัดลอกประวัติทั้งทริปทุกครั้ง
- T03 ประกาศ RecorderPort, Status และ TripSnapshot ใน src/recorder/web.ts ให้ native import เฉพาะ type เริ่มแล้วคืน tripId ใช้ changes เฉพาะทริปที่กำลังบันทึก ส่วน readTrip เปิดตาม id ที่ระบุผ่าน storage adapter ของแต่ละแพลตฟอร์ม
- T05 ประกาศ Frame เป็นภาพ RGBA กับเวลาไมโครวินาที และ VideoSpec เป็นชนิดงาน ขนาด fps และค่าที่บังคับ alpha ใน src/media/encode.ts ใช้เวลาเฟรมจำนวนเต็มจากดัชนีเพื่อลดการคลาดเคลื่อน T14 เป็นเจ้าของ Recipe ใน src/media/scene.ts ต้องอ้างอิง snapshot ที่ตรึงไว้หรือ Summary ของเดือนที่เลือก
- T08 ให้ src/areas/install.ts ประกาศ AreaPack และ AreaVersion ตาม ADD §4 อ่านข้อมูลเวอร์ชันเดียวกันทั้ง JS และบริการ native T10 ประกาศ Approach ใน src/core/roads.ts ระบุจุด ทิศ ระยะถนนและรหัสรอบผ่าน T11 ให้ src/core/alerts.ts คืน AlertDecision ที่มีสถานะถัดไปและรายการที่ส่งได้เพียงหนึ่งช่องทาง

## วิธีใช้แต่ละงาน

เลขเรื่องในหัวงานครอบคลุม A, B และ C ทุกข้อของแถวนั้นในตารางตรวจรับ ใช้ข้อกำหนดในแถวเป็นผลคาดหวังเพิ่มเติมจาก assertion ตัวอย่าง สร้าง fixture ในไฟล์ทดสอบของงาน ใช้ node:test กับ node:assert/strict และตั้งชื่อตัวแปรในตัวอย่างจากผลที่วัดจริง ห้ามป้อนค่าคาดหวังกลับเป็นผลทดสอบ

T01 เพิ่ม esbuild, typescript, tsx, Playwright และ type declarations เป็น devDependencies พร้อม React และ React DOM ตั้ง npm test ให้ครอบคลุมชุดเดิมและใหม่ด้วย `node --import tsx --test` ใช้ `npx playwright install chromium` สำหรับทดสอบ UI และให้ harness เปิดเว็บทดสอบในเครื่องจาก build ที่กำลังตรวจ พอร์ตที่ทดสอบด้วย fake ต้องทวนบนอุปกรณ์ตาม G1–G3 ด้วย หากงานเพิ่ม dependency ให้รวม package.json และ package-lock.json ใน commit นั้นเสมอ

## เกณฑ์ทดสอบร่วม

**G1 — บันทึก** หลัง build ใช้ `npx cap sync` แล้ว `npx cap open android` บน Android Studio และ `npx cap open ios` บน Mac ที่มี Xcode และสิทธิ์ลงเครื่อง ติดตั้งรุ่นทดสอบจริง ใช้เส้นทางควบคุม 30 นาทีแยกระบบให้มี fix ทุกนาที ล็อกจอและสลับแอปจนครบ 30 นาที แยกรอบถอนสิทธิ์และหยุด ตรวจ seq หลังเปิดใหม่ รอบ T11 ต้องแจ้งครั้งเดียวตามเกณฑ์แม้ออฟไลน์ เทียบเว็บมือถือที่กลับจากพื้นหลังโดยระบุช่องว่างจริง

**G2 — สื่อ** ใช้ Safari iPhone, Chrome Android, แอปทั้งสองบนโทรศัพท์เดียวกัน และเว็บคอม บันทึก OS รุ่นเบราว์เซอร์ ชิป หน่วยความจำสูงสุด เวลา ขนาดและชนิดไฟล์ ทดสอบ 1920×1080 กับ 3840×2160 ที่ 30 fps เป็นค่าทดลอง ตรวจต้น กลาง ท้ายด้วยตัวถอดรหัสที่รองรับ alpha รวมถึงวางบนพื้นสว่างและมืด T05 ใช้เฟรมควบคุม T15 ใช้ทริปจริงที่อนุญาต เตรียมพื้นที่ ปิดเน็ต เปิด ZIP และสร้าง A/B/C ตรวจซ้ำออนไลน์ ไม่มีการส่งพิกัดหรือไฟล์ ถ้า codec ทดลองไม่ผ่านให้ทำเครื่องหมายติดขัดและทดลองตัวอื่นในเครื่องตาม ADD ห้ามเปลี่ยนข้อกำหนด

**G3 — รับงาน** บันทึก CSV ด้วยคอลัมน์ ac,platform,build,device,os,browser,dataVersion,network,status,evidence,reason หนึ่งแถวต่อคู่เกณฑ์กับแพลตฟอร์ม ใช้ PASS/FAIL/BLOCKED/NA ระบุเหตุผลเมื่อเกณฑ์เจาะจงระบบอื่น ทุก AC ต้องมี PASS ที่ตรวจสอบได้ครบระบบที่เกี่ยวข้อง ตรวจเว็บสาธารณะและซอร์สจริง ทดสอบภาคสนามเขาใหญ่และดอยอินทนนท์โดยผู้โดยสารเทียบตำแหน่ง เวลา และจำนวนเตือนผิด ซ้ำ พลาดกับจุดอ้างอิงที่ผ่านการตรวจ ไม่เปิดเผยเส้นทางส่วนตัว ข้อที่ไม่มีหลักฐานให้คง BLOCKED

### Task 01 · รักษาหน้าขับเดิมและจุดเริ่ม React · Stories 07

**Files:** `build.mjs` `package.json` `package-lock.json` `public/index.html` `public/app.js` `public/style.css` `src/main.tsx` `src/Drive.tsx` `src/assistant.ts` `tsconfig.json` · Test `test/drive.test.js`

**Interfaces:** รับ `public/trip.js → demoTrip()` → ส่งออก `Drive({snapshot,actions}: DriveProps): ReactElement, answer(snapshot: Snapshot, question: string): string`

- [ ] ติดตั้ง dependencies และตั้ง test runner ตามส่วนวิธีใช้ ตรวจว่า test/trip.test.js ยังผ่านก่อนเขียนกรณีใหม่
- [ ] เขียนกรณี `drive` ใน `test/drive.test.js` ให้ครอบคลุม วัด DOM 360×800 และ 390×844 จากเบราว์เซอร์จริงด้วย Playwright ตรวจเส้นแดง หัวรถ HUD กราฟ ปุ่มและผู้ช่วยออฟไลน์ในเมนู ทั้งก่อนและหลังลาก

```js
assert.deepEqual(viewports.map(v => v.scrollOverflow), [0,0])
```

- [ ] รัน `node --import tsx --test test/drive.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ตรึงภาพเดิมด้วย demoTrip ก่อนย้าย ใช้ esbuild รวม React/TS เข้า dist ก่อนสร้าง hash เดิม เก็บ MapLibre 5.24.2 ใน ref เดียว ผูกปุ่มตามรถ ลากแผนที่ เมนู และคำถามสรุปแบบกฎในเครื่อง กำหนด Snapshot เป็นสถานะหน้าจอที่อ่านอย่างเดียวและ DriveProps เป็น snapshot พร้อม callback ของปุ่ม
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/drive.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- build.mjs package.json package-lock.json public/index.html public/app.js public/style.css src/main.tsx src/Drive.tsx src/assistant.ts tsconfig.json test/drive.test.js
git commit -m "T01 รักษาหน้าขับเดิมและจุดเริ่ม React" -- build.mjs package.json package-lock.json public/index.html public/app.js public/style.css src/main.tsx src/Drive.tsx src/assistant.ts tsconfig.json test/drive.test.js
```

### Task 02 · เก็บทุกจุดและแยกข้อมูลที่ใช้วาด · Stories 03 05 08 09

**Files:** `src/core/model.ts` `src/core/fixes.ts` `src/core/metrics.ts` `public/trip.js` · Test `test/fixes.test.js`

**Interfaces:** รับ `elevation(latitude, longitude, altitude), distanceBetween(a,b)` → ส่งออก `reduceFix(state: State, fix: Fix): State, metrics(points: readonly Fix[]): Metrics`

- [ ] เขียนกรณี `fixes` ใน `test/fixes.test.js` ให้ครอบคลุม ป้อน 12,001 จุดห่าง 2 ม. รวมเวลาเท่ากันแต่คนละ seq แทรกจุดผิดเพิ่ม ทดสอบ 50/51 ม. 30/31 วินาที เวลาไหลย้อน ความสูงขาด MSL ไม่ถูกลบซ้ำ ทิศ 359→000 และหยุด

```js
assert.deepEqual([kept, staleAt16, segmentAfter31, up, down, kmh], [12001,true,2,10,-4,36])
```

- [ ] รัน `node --import tsx --test test/fixes.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ประกาศ Trip, Segment, Fix ตาม ADD §3 และ State รวมจุดที่เพิ่งรับกับสถานะล่าสุด แยกการลดจุดวาดออกจากการเก็บ กรองค่าผิดช่วงและ accuracy >50 ม. ระยะรถจอดใช้จุดอ้างอิงจนเคลื่อนเกินความคลาดเคลื่อน คำนวณความชันในช่วงเดิม 90–250 ม. เปลี่ยน datum ครั้งเดียว เชื่อม metrics เข้ากับ Snapshot
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/fixes.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/core/model.ts src/core/fixes.ts src/core/metrics.ts public/trip.js test/fixes.test.js
git commit -m "T02 เก็บทุกจุดและแยกข้อมูลที่ใช้วาด" -- src/core/model.ts src/core/fixes.ts src/core/metrics.ts public/trip.js test/fixes.test.js
```

### Task 03 · บันทึกเว็บและกู้ข้อมูลเดิม · Stories 01 02 06 25

**Files:** `src/storage/web.ts` `src/storage/legacy.ts` `src/recorder/web.ts` `src/Drive.tsx` `public/app.js` · Test `test/web.test.js`

**Interfaces:** รับ `reduceFix(state,fix), metrics(points)` → ส่งออก `RecorderPort.start(requestId: string): Promise<string>, stop(tripId: string): Promise<void>, status(): Promise<Status>, changes(afterSeq: number): Promise<Fix[]>, readTrip(id: string): Promise<TripSnapshot>`

- [ ] เขียนกรณี `web` ใน `test/web.test.js` ให้ครอบคลุม จำลองสองแท็บและคำสั่งเริ่มซ้ำ จอดนาน หยุดแล้ว callback มาช้า ปฏิเสธสิทธิ์ พื้นที่เต็ม เปิดใหม่หลัง transaction ล้มเหลว ทดสอบลบหรือยกเลิกและข้อความเว็บครั้งเดียวหลังขาด 30 วินาที

```js
assert.deepEqual([tripCount, lateWrites, migratedCopies, inventedTimes], [1,0,1,0])
```

- [ ] รัน `node --import tsx --test test/web.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] สร้าง IndexedDB เก็บ trip, segment, fix, active generation และ migration marker แบบ atomic ย้าย doi-trip-v1 ครั้งเดียวหลังตรวจจำนวน ติดป้ายไม่มีเวลา ใช้ watchPosition หลังเริ่มเท่านั้น ปิดการเขียนเดิม ผูกปุ่มและสัญญาณค้าง รวมแถบกลับจากพื้นหลังตาม PRD
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/web.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/storage/web.ts src/storage/legacy.ts src/recorder/web.ts src/Drive.tsx public/app.js test/web.test.js
git commit -m "T03 บันทึกเว็บและกู้ข้อมูลเดิม" -- src/storage/web.ts src/storage/legacy.ts src/recorder/web.ts src/Drive.tsx public/app.js test/web.test.js
```

### Task 04 · พิสูจน์ Native GPS ขณะล็อกจอ · Stories 26 27

**Files:** `capacitor.config.ts` `package.json` `package-lock.json` `src/recorder/native.ts` `src/main.tsx` `android/app/src/main/AndroidManifest.xml` `android/app/src/main/java/org/doidriver/app/RecorderService.kt` `ios/App/App/Info.plist` `ios/App/App/RecorderPlugin.swift` `scripts/bundle-core.mjs` · Test `test/native.test.js`

**Interfaces:** รับ `RecorderPort, reduceFix(state,fix)` → ส่งออก `createNativeRecorder(): RecorderPort, onLocation(fix: Fix): Promise<void>`

- [ ] เขียนกรณี `native` ใน `test/native.test.js` ให้ครอบคลุม ทดสอบ bridge กับข้อมูลจำลองแล้วอ่าน log จริงจากทั้งสองเครื่องตาม G1 ถอนสิทธิ์กลางทริป เปิด UI ซ้ำ และหยุดบริการ ตรวจเทียบผล core กับเว็บทีละ seq

```js
assert.deepEqual([ios.minutesWithFix,android.minutesWithFix,afterStop,duplicates],[30,30,0,0])
```

- [ ] รัน `node --import tsx --test test/native.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ใช้ Capacitor webDir dist สร้าง android/ และ ios/ พร้อม project files ด้วย appId ทดสอบ org.doidriver.app เชื่อมบริการ Android foreground location และ iOS Core Location ถึง SQLite แบบผู้เขียนเดียว เรียกกฎ JS ที่ฝังจาก bundle-core โดยไม่รอ WebView กลับมารับเฉพาะ seq ที่ขาด ผูก lifecycle และสิทธิ์
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/native.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน รวมไฟล์โครงการ native ที่สร้างใหม่ ตรวจไม่ให้มี signing keys, local.properties และ build outputs

```sh
git add -- capacitor.config.ts package.json package-lock.json src/recorder/native.ts src/main.tsx android/ ios/ scripts/bundle-core.mjs test/native.test.js
git commit -m "T04 พิสูจน์ Native GPS ขณะล็อกจอ" -- capacitor.config.ts package.json package-lock.json src/recorder/native.ts src/main.tsx android/ ios/ scripts/bundle-core.mjs test/native.test.js
```

### Task 05 · พิสูจน์การเข้ารหัสไฟล์เดียวบนทุกเครื่อง · Stories 43

**Files:** `src/media/encode.ts` `src/media/alpha.ts` `src/media/probe.ts` `docs/adr/0002-local-encoding.md` · Test `test/alpha.test.js`

**Interfaces:** รับ `เฟรม RGBA สังเคราะห์พร้อมเวลาและค่า alpha ที่ทราบ` → ส่งออก `probe(spec: VideoSpec): Promise<Capability>, encode(frames: AsyncIterable<Frame>, spec: VideoSpec, signal: AbortSignal): Promise<File>`

- [ ] เขียนกรณี `alpha` ใน `test/alpha.test.js` ให้ครอบคลุม ถอดรหัสไฟล์จริงด้วยตัวอ่านอิสระ วัดพิกเซลกลางช่องว่าง โลโก้ทึบ และขอบกึ่งโปร่งใสบนพื้นขาวดำทั้ง 1080p และ UHD ทดสอบพื้นที่เต็มขณะเขียนตาม G2

```js
assert.deepEqual([files,width,height,emptyAlpha,logoAlpha],[1,3840,2160,0,255])
```

- [ ] รัน `node --import tsx --test test/alpha.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ทดสอบ MP4/H.264 สำหรับ A/B และทดลอง WebM VP9 พร้อม alpha สำหรับ C เริ่มจาก WebCodecs กับ muxer ทดสอบตัวเข้ารหัสในเครื่องผ่าน WASM หรือ native หากช่อง alpha สูญหาย บันทึกตัวเลือกที่ผ่านจริงแยกต่อระบบ คิวไม่เกินสองเฟรมที่รอส่งเข้า encoder เขียนชั่วคราว ยกเลิกแล้วล้างไฟล์
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/alpha.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/media/encode.ts src/media/alpha.ts src/media/probe.ts docs/adr/0002-local-encoding.md test/alpha.test.js
git commit -m "T05 พิสูจน์การเข้ารหัสไฟล์เดียวบนทุกเครื่อง" -- src/media/encode.ts src/media/alpha.ts src/media/probe.ts docs/adr/0002-local-encoding.md test/alpha.test.js
```

### Task 06 · แคชแผนที่และเปิดออฟไลน์ · Stories 04

**Files:** `public/sw.js` `build.mjs` `src/map/cache.ts` `src/map/terrain.ts` `src/Drive.tsx` `docs/data-sources.md` · Test `test/cache.test.js`

**Interfaces:** รับ `metrics(points), DriveProps` → ส่งออก `prepareCache(): Promise<CacheStatus>, coverage(bounds: Bounds): Coverage`

- [ ] เขียนกรณี `cache` ใน `test/cache.test.js` ให้ครอบคลุม เปิดพื้นที่แล้วตัดเน็ต 30 นาที เปิดซ้ำ ออกนอกแคชและกลับออนไลน์ ระหว่างบันทึกให้ SW รุ่นใหม่รอติดตั้ง ทดสอบแยกภาพถนนจากข้อมูลคำนวณเส้นทาง

```js
assert.deepEqual([cachedView, outsideGraph, newTripPointsLost, mixedBuilds],[true,true,0,0])
```

- [ ] รัน `node --import tsx --test test/cache.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ตรวจสิทธิ์แยกการแสดง แคชและส่งออก บันทึกที่มา เลือกแหล่งที่อนุญาต ผูก MapLibre กับที่เก็บ tile ที่เปิดจริงบนเว็บและ native เก็บ UI ฟอนต์ กริดและส่วนสร้างสื่อครบก่อนประกาศพร้อม สลับ cache หลังหยุดงานเท่านั้น จำกัดพื้นที่แคชแยกจากทริป
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/cache.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- public/sw.js build.mjs src/map/cache.ts src/map/terrain.ts src/Drive.tsx docs/data-sources.md test/cache.test.js
git commit -m "T06 แคชแผนที่และเปิดออฟไลน์" -- public/sw.js build.mjs src/map/cache.ts src/map/terrain.ts src/Drive.tsx docs/data-sources.md test/cache.test.js
```

### Task 07 · ภาษาและการเข้าถึงฟรี · Stories 29 35

**Files:** `src/i18n.ts` `src/Drive.tsx` `src/About.tsx` `public/style.css` `public/fonts/NotoSansThai.woff2` `public/fonts/NotoSans.woff2` `README.md` · Test `test/locale.test.js`

**Interfaces:** รับ `Snapshot, prepareCache()` → ส่งออก `resolveLocale(choice: 'auto'|'th'|'en', country: string|null, system: string): 'th'|'en', t(key: string): string`

- [ ] เขียนกรณี `locale` ใน `test/locale.test.js` ให้ครอบคลุม สลับภาษาออฟไลน์ ทดสอบชื่อไทยยาวไม่บังเข็มทิศ ข้อความแจ้งเตือน ผู้ช่วย สื่อ และปุ่มใช้งานฟรีทุกฟีเจอร์

```js
assert.deepEqual([thai,abroad,manual,noFix,missingKeys],['th','en','th','en',0])
```

- [ ] รัน `node --import tsx --test test/locale.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ใช้พิกัดที่ได้รับอนุญาตเทียบเขตประเทศในเครื่อง ระหว่างรอใช้ภาษาระบบ จำการเลือกเอง และใช้ชุดคำเดียวทุกช่องทาง ฝังฟอนต์พร้อมใบอนุญาต ระบุ Free forever. No ads. Open source. และคำไทย การบริจาคไม่มีสิทธิ์เพิ่ม ไม่มีระบบเก็บเงิน
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/locale.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/i18n.ts src/Drive.tsx src/About.tsx public/style.css public/fonts/NotoSansThai.woff2 public/fonts/NotoSans.woff2 README.md test/locale.test.js
git commit -m "T07 ภาษาและการเข้าถึงฟรี" -- src/i18n.ts src/Drive.tsx src/About.tsx public/style.css public/fonts/NotoSansThai.woff2 public/fonts/NotoSans.woff2 README.md test/locale.test.js
```

### Task 08 · ตรวจและเผยแพร่ชุดข้อมูลนำร่อง · Stories 11 12 13 14 15 18 24

**Files:** `scripts/build-areas.mjs` `data/khao-yai.json` `data/doi-inthanon.json` `src/areas/install.ts` `docs/data-sources.md` `build.mjs` · Test `test/areas.test.js`

**Interfaces:** รับ `ข้อมูลที่ได้รับสิทธิ์และ PR อนุมัติจากผู้ตรวจ` → ส่งออก `buildArea(input: AreaSource): AreaPack, install(pack: AreaPack): Promise<AreaVersion>`

- [ ] เขียนกรณี `areas` ใน `test/areas.test.js` ให้ครอบคลุม ทดสอบพิกัดผิด สิทธิ์ขาด PR พร้อมกัน โหลดขาดกลางคันและย้อนรุ่น เตรียมตัวอย่างแยกจากสองพื้นที่จริง ตรวจตลาด ห้องน้ำ จุดชมวิวและด่านหลายทาง

```js
assert.deepEqual([invalidPublished,duplicates,activeAfterBrokenUpdate],[0,0,'v1'])
```

- [ ] รัน `node --import tsx --test test/areas.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] บันทึกรหัส ที่มา สิทธิ์ วันตรวจ เวลาเปิด ค่าใช้บริการ จุดจริง ทางเข้ารถ ด่าน เขตและกราฟถนนมีทิศกับข้อห้ามเลี้ยว ตรวจ PR เทียบรุ่นฐานก่อนสร้างไฟล์ static พร้อม manifest แสดงขนาด รุ่น และพื้นที่ ตรวจ checksum ก่อนสลับทั้งชุด เก็บชุดเดิมระหว่างทริป
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/areas.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- scripts/build-areas.mjs data/khao-yai.json data/doi-inthanon.json src/areas/install.ts docs/data-sources.md build.mjs test/areas.test.js
git commit -m "T08 ตรวจและเผยแพร่ชุดข้อมูลนำร่อง" -- scripts/build-areas.mjs data/khao-yai.json data/doi-inthanon.json src/areas/install.ts docs/data-sources.md build.mjs test/areas.test.js
```

### Task 09 · เสนอและแก้จุดผ่านชุมชน · Stories 16 17

**Files:** `src/areas/issue.ts` `src/Report.tsx` `src/Drive.tsx` `.github/ISSUE_TEMPLATE/poi.yml` · Test `test/issue.test.js`

**Interfaces:** รับ `AreaPack, t(key)` → ส่งออก `issueUrl(draft: PublicPointChange): URL`

- [ ] เขียนกรณี `issue` ใน `test/issue.test.js` ให้ครอบคลุม ทดสอบเพิ่ม แก้ ปิดจุด ชื่อไทยมี & และ # เปิดลิงก์จำลอง ตรวจค่าหลัง decode และกรณียกเลิกโดยไม่สร้าง Issue จริง

```js
assert.deepEqual([tripFields,autoSubmissions,offlineSuccess],[0,0,false])
```

- [ ] รัน `node --import tsx --test test/issue.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] แสดงค่าเดิมและใหม่ คำเตือนสาธารณะและบัญชี GitHub ส่งเฉพาะข้อมูลจุดที่เลือกเอง สร้างแบบฟอร์ม GitHub Issues ให้ผู้ใช้กดยืนยันบน GitHub ไม่มีการส่งอัตโนมัติ
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/issue.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/areas/issue.ts src/Report.tsx src/Drive.tsx .github/ISSUE_TEMPLATE/poi.yml test/issue.test.js
git commit -m "T09 เสนอและแก้จุดผ่านชุมชน" -- src/areas/issue.ts src/Report.tsx src/Drive.tsx .github/ISSUE_TEMPLATE/poi.yml test/issue.test.js
```

### Task 10 · คำนวณระยะถนนและเขตอุทยาน · Stories 10 21 22

**Files:** `src/core/roads.ts` `src/core/parks.ts` `src/map/markers.ts` `src/Drive.tsx` · Test `test/roads.test.js`

**Interfaces:** รับ `AreaPack, Fix, Metrics` → ส่งออก `ahead(pack: AreaPack, fix: Fix, rangeM: number): Approach[], parkAt(pack: AreaPack, fixes: Fix[]): string|null`

- [ ] เขียนกรณี `roads` ใน `test/roads.test.js` ให้ครอบคลุม ทดสอบระยะ 500 ม. ถนนคู่ขนาน ทางย้อนศร ทางวน จุดตัดออก รูโหว่ในเขตและ GPS คร่อมเขต เปรียบเทียบผลตัดเน็ตกับออนไลน์

```js
assert.deepEqual([air300road4000,at501,at500,gate299,gate300,gate301],[0,0,1,1,1,2])
```

- [ ] รัน `node --import tsx --test test/roads.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] จับคู่ทิศกับถนน เดินตามขอบที่ผ่านได้จนถึงทางแยกไม่แน่ชัด หยุดวงวนด้วยขอบและทิศที่ผ่านแล้ว วัดถึงทางเข้ารถและจุดตัดเข้าเขต รวมด่านเดียวกันภายใน 300 ม. แสดงหมุดเมื่อระบุทางไม่ได้ ใช้สองจุดชัดเจนยืนยันชื่อเขตอิสระจากสวิตช์
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/roads.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/core/roads.ts src/core/parks.ts src/map/markers.ts src/Drive.tsx test/roads.test.js
git commit -m "T10 คำนวณระยะถนนและเขตอุทยาน" -- src/core/roads.ts src/core/parks.ts src/map/markers.ts src/Drive.tsx test/roads.test.js
```

### Task 11 · ส่งการเตือนครั้งเดียว · Stories 19 20 23 28

**Files:** `src/core/alerts.ts` `src/Settings.tsx` `src/Drive.tsx` `src/recorder/web.ts` `src/recorder/native.ts` `android/app/src/main/java/org/doidriver/app/RecorderService.kt` `ios/App/App/RecorderPlugin.swift` · Test `test/alerts.test.js`

**Interfaces:** รับ `ahead(pack,fix,rangeM), parkAt(pack,fixes), t(key)` → ส่งออก `notify(events: Approach[], settings: Settings, state: AlertState): AlertDecision`

- [ ] เขียนกรณี `alerts` ใน `test/alerts.test.js` ให้ครอบคลุม ตรวจระยะ 99/100/5000/5001 และทศนิยม ข้าม 510→480 เปลี่ยนสถานะจอขณะส่ง วกกลับ ปฏิเสธสิทธิ์ ตรวจ G1 ซ้ำพร้อมการเตือนจริงทั้งสองพื้นที่

```js
assert.deepEqual([switchCases,alertsAfterFiveOscillations,channelsPerEvent],[16,1,1])
```

- [ ] รัน `node --import tsx --test test/alerts.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] เก็บสวิตช์ปิดเริ่มต้น ระยะ 800/1200/500/1000 จำนวนเต็ม 100–5000 ม. กรองร้านปิด รวมร้านตามทางเข้าและหมวด คิวใกล้ก่อนแสดง 5 วินาที ตรวจซ้ำเมื่อเปลี่ยนจอหรือปิดหมวด บันทึกรหัสรอบผ่านพร้อม fix ปลดเมื่อพ้นระยะเพิ่ม 200 ม. ขอสิทธิ์แจ้งแยกจาก GPS
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/alerts.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/core/alerts.ts src/Settings.tsx src/Drive.tsx src/recorder/web.ts src/recorder/native.ts android/app/src/main/java/org/doidriver/app/RecorderService.kt ios/App/App/RecorderPlugin.swift test/alerts.test.js
git commit -m "T11 ส่งการเตือนครั้งเดียว" -- src/core/alerts.ts src/Settings.tsx src/Drive.tsx src/recorder/web.ts src/recorder/native.ts android/app/src/main/java/org/doidriver/app/RecorderService.kt ios/App/App/RecorderPlugin.swift test/alerts.test.js
```

### Task 12 · คลัง กลุ่ม และสถิติ · Stories 45 46 48

**Files:** `src/history/library.ts` `src/history/stats.ts` `src/History.tsx` `src/Drive.tsx` · Test `test/history.test.js`

**Interfaces:** รับ `readTrip(id), metrics(points)` → ส่งออก `group(name: string, ids: string[]): Promise<string>, summarize(trips: TripSnapshot[], month?: string): Summary`

- [ ] เขียนกรณี `history` ใน `test/history.test.js` ให้ครอบคลุม จัดกลุ่มสามทริปสองวัน เปิดใหม่ ย้ายออก ลบหนึ่งทริป ทดสอบข้ามเที่ยงคืนวันที่สิ้นเดือนและทริปนอกสองพื้นที่ ห้ามรวมการนับเขตที่พักไว้

```js
assert.deepEqual([uniqueTrips,afterUngroup,afterDelete,bridgedGaps],[3,3,2,0])
```

- [ ] รัน `node --import tsx --test test/history.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] เก็บความสัมพันธ์ตามรหัส แยกคลังจำลอง ลบแบบยืนยัน คำนวณระยะ เวลาขับ จำนวนทริป สูงสุด ชันสูงสุดและไต่สะสมจากช่วงจริง วาดเส้นสะสมทั่วไทยตามความถี่พร้อมคำอธิบาย ตัดเดือนเวลาไทย
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/history.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/history/library.ts src/history/stats.ts src/History.tsx src/Drive.tsx test/history.test.js
git commit -m "T12 คลัง กลุ่ม และสถิติ" -- src/history/library.ts src/history/stats.ts src/History.tsx src/Drive.tsx test/history.test.js
```

### Task 13 · ย้ายทริปและแชร์ · Stories 37 38 39

**Files:** `src/archive/format.ts` `src/archive/share.ts` `src/history/library.ts` `src/History.tsx` `src/recorder/native.ts` · Test `test/archive.test.js`

**Interfaces:** รับ `TripSnapshot, readTrip(id)` → ส่งออก `pack(files: File[]): Promise<File>, openTrip(file: File): Promise<TripSnapshot>, share(file: File): Promise<void>`

- [ ] เขียนกรณี `archive` ใน `test/archive.test.js` ให้ครอบคลุม เลือกวิดีโออย่างเดียว ข้อมูลอย่างเดียว ทั้งคู่ ตรวจเวลากับต้นฉบับ เปิดซ้ำและยกเลิก ทดสอบ ZIP เสีย path ../ ชื่อซ้ำ ขนาดจริงเกินที่ประกาศและ ZIP มีแต่สื่อ

```js
assert.deepEqual([singleFiles,combinedZips,openedPoints,historyBeforeSave],[1,1,12001,0])
```

- [ ] รัน `node --import tsx --test test/archive.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ใช้ trip.json v1 เก็บหน่วย เวลา UTC ช่วงและจุดครบ ไฟล์เดี่ยวส่งตรง หลายไฟล์ ZIP พร้อม manifest ขนาดและ SHA-256 เลือกไฟล์หรือลากวาง ตรวจขนาดแตกจริงเทียบงบพื้นที่ path ซ้ำและออกนอกคลัง รุ่นผิดหรือ GPS ขาด เปิดชั่วคราวจนสั่งเก็บ ตรวจรหัสชน แชร์ผ่านระบบหรือดาวน์โหลดเมื่อเว็บแชร์ไม่ได้ บันทึกข้อจำกัดตาม 37B
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/archive.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/archive/format.ts src/archive/share.ts src/history/library.ts src/History.tsx src/recorder/native.ts test/archive.test.js
git commit -m "T13 ย้ายทริปและแชร์" -- src/archive/format.ts src/archive/share.ts src/history/library.ts src/History.tsx src/recorder/native.ts test/archive.test.js
```

### Task 14 · เล่นย้อนหลังและจับภาพสด · Stories 30 31 40 41

**Files:** `src/media/timeline.ts` `src/media/scene.ts` `src/Replay.tsx` `src/Drive.tsx` · Test `test/scene.test.js`

**Interfaces:** รับ `TripSnapshot, metrics(points), coverage(bounds)` → ส่งออก `sample(trip: TripSnapshot, ms: number): SceneState, draw(state: SceneState, recipe: Recipe): Frame`

- [ ] เขียนกรณี `scene` ใน `test/scene.test.js` ให้ครอบคลุม เลือก 10 ถึงก่อน 30 วินาที ตรวจช่วงกลับด้าน จุดเริ่ม กลาง ท้าย มุมกล้องและค่า GPS ภาพสดระหว่างรถเคลื่อน การเลื่อนเวลาต้องไม่หยุดบันทึก

```js
assert.deepEqual([durationSeconds,framesAt30fps,gapLine,menuVisible],[20,600,false,false])
```

- [ ] รัน `node --import tsx --test test/scene.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] สร้างฉากร่วมจาก snapshot แยกจากต้นฉบับ ใช้ช่วง [เข้า,ออก) และเวลาเฟรมตาม ADD §5 ผูกกราฟ กล้อง ทิศ มุมก้ม ระยะและ dashboard เข้ากับนาฬิกาเดียว ตรึง PNG สด ณ เวลากดโดยตัดเมนู
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/scene.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/media/timeline.ts src/media/scene.ts src/Replay.tsx src/Drive.tsx test/scene.test.js
git commit -m "T14 เล่นย้อนหลังและจับภาพสด" -- src/media/timeline.ts src/media/scene.ts src/Replay.tsx src/Drive.tsx test/scene.test.js
```

### Task 15 · เรนเดอร์และตรวจสื่อในเครื่อง · Stories 32 33 34 42 44 49

**Files:** `src/media/export.ts` `src/media/scene.ts` `src/media/gif.ts` `src/Export.tsx` `src/Replay.tsx` `src/History.tsx` · Test `test/render.test.js`

**Interfaces:** รับ `sample(trip,ms), draw(state,recipe), encode(frames,spec,signal), summarize(trips,month), share(file)` → ส่งออก `render(recipe: Recipe, signal: AbortSignal): Promise<File>`

- [ ] เขียนกรณี `render` ใน `test/render.test.js` ให้ครอบคลุม ทดสอบ 60 วินาทีย่อเป็น 10 วินาที GIF เพดานทดลอง 15 วินาที เดือนว่าง พื้นที่เต็ม ยกเลิกแล้วทำใหม่ ทดสอบไฟล์จริงครบ G2 พร้อมตรวจเครือข่ายหลังกลับออนไลน์

```js
assert.deepEqual([alphaVideoCount,zipForVideoOnly,outboundRequests,partialSuccess],[1,0,0,false])
```

- [ ] รัน `node --import tsx --test test/render.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ต่อ encoder ที่ผ่าน G2 เข้ากับฉากจริง A/B MP4, GIF วน, C วิดีโอโปร่งใสไฟล์เดียว ปรับตำแหน่งสี่ชั้นข้อมูลได้ โลโก้ล่างซ้ายและเครดิตไม่ทับกัน รวมสรุปเดือน PNG/MP4 ปิดการร้องขอเครือข่ายในงาน render ขาดสิทธิ์ให้เลือกพื้นเรียบจากตัวอย่างก่อนเสมอ
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/render.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- src/media/export.ts src/media/scene.ts src/media/gif.ts src/Export.tsx src/Replay.tsx src/History.tsx test/render.test.js
git commit -m "T15 เรนเดอร์และตรวจสื่อในเครื่อง" -- src/media/export.ts src/media/scene.ts src/media/gif.ts src/Export.tsx src/Replay.tsx src/History.tsx test/render.test.js
```

### Task 16 · ตรวจซอร์สและหลักฐานปิดเฟส · Stories 36

**Files:** `README.md` `docs/data-sources.md` `scripts/check-acceptance.mjs` `docs/qa/phase-1.csv` · Test `test/acceptance.test.js`

**Interfaces:** รับ `ผลราย AC ตาม G3 และ build.mjs` → ส่งออก `checkAcceptance(rows: Evidence[]): string[]`

- [ ] เขียนกรณี `acceptance` ใน `test/acceptance.test.js` ให้ครอบคลุม รันกับชุดจำลองผ่านและตกก่อน จากนั้นตรวจ G3 ด้วยผลจริงเฉพาะข้อมูลที่เผยแพร่ได้ การผ่าน unit test ไม่เปลี่ยนสถานะหลักฐานภาคสนาม

```js
assert.deepEqual([validIds.size,validIds.has('47A'),missingEvidenceAccepted],[144,false,false])
```

- [ ] รัน `node --import tsx --test test/acceptance.test.js` ต้องเห็น FAIL ตรงพฤติกรรมที่ขาดหรือโมดูลใหม่ที่ยังไม่มี
- [ ] ระบุการสร้างเว็บและแอปจากเครื่องสะอาด การใช้ชุดตัวอย่าง สิทธิ์ MIT และเครดิตแยก ตรวจซอร์สสาธารณะของทั้งสามระบบตาม 36A ทำตัวตรวจผลแยกรหัสและแพลตฟอร์ม ปฏิเสธแถวซ้ำ ขาดหลักฐาน หรือใช้การจำลองแทนเครื่องจริง
- [ ] รัน `npm run build` แล้ว `node --import tsx --test test/acceptance.test.js` ต้องผ่านทุกกรณีของงาน
- [ ] รัน `npm test` ต้องผ่านทั้งชุดเดิมและใหม่ พร้อมเก็บผลตามเกณฑ์ของงานก่อนทำเครื่องหมายเสร็จ
- [ ] ตรวจ diff และ commit เฉพาะไฟล์ของงาน

```sh
git add -- README.md docs/data-sources.md scripts/check-acceptance.mjs docs/qa/phase-1.csv test/acceptance.test.js
git commit -m "T16 ตรวจซอร์สและหลักฐานปิดเฟส" -- README.md docs/data-sources.md scripts/check-acceptance.mjs docs/qa/phase-1.csv test/acceptance.test.js
```
