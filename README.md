# DoiDriver-ขับดอย

**ฟรีตลอดไป ไม่มีโฆษณา เปิดซอร์ส · Free forever. No ads. Open source.**

ใช้ได้ครบทุกฟีเจอร์ ส่งออกไม่จำกัด การสนับสนุนครั้งเดียวหรือรายเดือนไม่ให้สิทธิพิเศษ รุ่นนี้ไม่มีระบบรับเงิน
All features are free with unlimited exports. One-time or monthly support gives no extra benefits. This version accepts no payments.

เลือก **เพิ่มเติม → ตั้งค่า → ภาษา** เพื่อใช้ไทยหรืออังกฤษแม้ออฟไลน์ โหมดอัตโนมัติใช้ภาษาระบบก่อน แล้วใช้ไทยเมื่อพิกัด GPS ที่ได้รับอนุญาตอยู่ในไทย นอกไทยใช้ภาษาอังกฤษ การเปลี่ยนภาษาไม่เปิด GPS เพิ่ม
Use **More → Settings → Language** to override automatic selection offline. Automatic uses Thai on Thai systems and English otherwise until a live location is available. The country check runs on-device.

The approximate border in `src/thailand.json` is for language selection only. Small islands and points near borders may be misclassified. Source [Natural Earth 1:10m Admin 0 v5.1.2](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_10m_admin_0_countries.geojson) ([public domain](https://www.naturalearthdata.com/about/terms-of-use/)). Extract the THA feature by ADM0_A3 and save its MultiPolygon coordinates rounded to five decimal places. Noto Sans and Noto Sans Thai ship with their OFL licenses in `vendor/`.

## ทดลองใช้งาน

[เปิด DoiDriver บนเว็บ](https://gps-raw-viewer.vercel.app/) แล้วอนุญาตตำแหน่งเพื่อดูจุดปัจจุบัน กดปุ่มบันทึกเมื่อต้องการเก็บทริป ทริปที่บันทึกและไฟล์ส่งออกอยู่ในอุปกรณ์ที่ใช้งาน

เบราว์เซอร์อาจพัก GPS เมื่อสลับแอปหรือล็อกหน้าจอ ใช้แอป Android ถ้าต้องบันทึกต่อเนื่องในเบื้องหลัง รุ่นทดสอบยังอยู่ระหว่างตรวจรับบนอุปกรณ์จริง

- เปิดครั้งแรกเลือกภาษาและกดดำเนินการต่อเพื่อขอสิทธิ์ หรือกดไว้ทีหลัง แตะวงกลมแดงกลางแถบล่างเพื่อบันทึก แตะสี่เหลี่ยมแดงเพื่อหยุด เปิดเว็บไว้ด้านหน้า ระบบอาจพัก GPS เมื่อล็อกจอหรือสลับแอป แอปมือถือยังรอทดสอบการบันทึกเบื้องหลัง 30 นาที
- เปิดเว็บครั้งแรกขณะออนไลน์เพื่อให้เบราว์เซอร์เก็บไฟล์สำหรับใช้ภายหลัง แอปและเว็บมีหมุดกับแนวเขตของเขาใหญ่และดอยอินทนนท์ให้โดยอัตโนมัติ ทั้งสองชุดเป็นตัวอย่างที่ยังไม่ได้ตรวจภาคสนาม เปิดกลับมาจะเห็นบริเวณจากพิกัดล่าสุดที่เก็บไว้ในเครื่องระหว่างรอ GPS แผนที่ถนน OSM ใช้แคช HTTP ของเบราว์เซอร์ตามอายุที่ผู้ให้บริการกำหนดและเปิดใช้ขณะออนไลน์ ภูมิประเทศออฟไลน์ขึ้นกับไทล์ที่เก็บไว้ ผู้ให้บริการไทล์เห็นบริเวณที่เปิดดู ระบบอาจล้างแคชและข้อมูลเว็บ ควรสำรองทริปก่อนล้างพื้นที่
- ส่งออกจากหน้าเล่นย้อนหลังในเครื่อง แบบ A ใช้ภูมิประเทศที่มี หากขาดให้เลือกดูตัวอย่างแบบ B เอง แบบ A/B ใช้ MP4 หรือ GIF (ไม่เกิน 15 วินาทีหลังปรับความเร็ว) แบบ C ใช้ WebM VP9 โปร่งใสไฟล์เดียว เลือกข้อมูลดิบร่วมด้วยจึงรวมวิดีโอใน ZIP ตรวจผู้รับก่อนแชร์เพราะข้อมูลดิบมีพิกัด
- การเข้ารหัสขึ้นกับเบราว์เซอร์ หน่วยความจำ และพื้นที่ว่าง การทดสอบคลิปสั้นใน Chromium ยังยืนยันการส่งออก 4K ทริปยาวและความโปร่งใสบนโทรศัพท์ไม่ได้

## Build from a clean checkout

Use Node.js 26 with npm (tested with 26.12.1), Python 3 for this static server and the locked dependencies. Run at the repository root. The checked-in preview data and demo require no project backend or separate map extract.

```sh
npm ci
npm run build
python -m http.server 8762 --directory dist
```

Open http://localhost:8762 and allow location to see your position. Use HTTPS for GPS and service workers on remote devices. For tests, install FFmpeg and ffprobe with libvpx-vp9 on PATH, then run the following in a separate terminal after stopping the server. The test command rebuilds dist.

```sh
npx playwright install chromium
npx tsc --noEmit
npm test
```

### Native test builds

After each web build run `npx cap sync` to copy dist into the tracked Capacitor projects. Android debug builds from alpha 2 use `org.doidriver.app.preview` (DoiDriver Preview) to coexist with alpha 1. Each installation stores its own trips. Export a ZIP in the old app, open it in Preview and save to the library. The release identifier is `org.doidriver.app`. Keep credentials and local SDK paths out of Git.

- Android uses [android/](android/) with JDK 21, Android Studio and SDK 36. Run `npx cap open android`, sync Gradle and run the app debug target on a connected device with API 24 or later. For a debug APK run `./gradlew assembleDebug` in android (Windows PowerShell uses `.\gradlew.bat assembleDebug`).
- iOS uses [ios/](ios/) with macOS, Xcode and Swift Package Manager. Run `npx cap open ios`, resolve packages, select a signing team and run the App scheme on a provisioned iPhone with iOS 15 or later.

## Phase 1 evidence

[Coverage](docs/superpowers/plans/2026-12-31-doidriver-coverage.csv) maps 42 stories to 126 criteria. [G3 evidence](docs/qa/phase-1.csv) starts blocked. Run `node scripts/check-acceptance.mjs` or pass a candidate CSV path. A nonzero exit means unresolved results or invalid input. Keep one line per AC and platform. Use safari-ios, chrome-android, desktop-web, ios and android. Only 04B and 25 are web-specific, 26 requires the iOS app and 27 the Android app. Mark excluded pairs NA with a reason.

Record PASS or FAIL with the exact build, device as `physical:<model>`, OS, browser or WebView version, data version, network condition and a redacted evidence reference. Explain failures and BLOCKED rows. Keep private tracks out of Git. The checker validates declarations only. Reviewers must open the evidence and verify the build, physical hardware and results under [G1–G3](docs/superpowers/plans/2026-12-31-doidriver-implementation.md). Automated desktop and simulated GPS tests confer no approval. For 36A verify anonymous public access to the same revision of [web](src/), [static assets](public/), Android, iOS, build files and [MIT license](LICENSE). Publication of this revision remains unverified.

See [data sources and community review](docs/data-sources.md) for map and font credits, pilot licenses, point proposals and version checks.

## ข้อมูลความสูง

แอปหักค่าระดับจีออยด์ EGM96 ออกจากความสูง WGS84 ของเบราว์เซอร์ เพื่อประมาณความสูงเหนือระดับน้ำทะเลในช่วง 4–24°N, 92–108°E แบบออฟไลน์ จุดข้อมูลความสูงที่ขาดจะเว้นช่วงในกราฟ ความชันคำนวณจากจุด GPS ที่ยอมรับในช่วงประมาณ 90–250 เมตร หากอุปกรณ์ไม่มีค่าความสูง แอปอาจแสดงความสูงพื้นดินจากแผนที่ที่โหลดไว้ และระบุแหล่งที่มาแยกจาก GPS

- ข้อมูลจีออยด์ [NGA EGM96](https://github.com/OSGeo/PROJ-data/blob/master/us_nga/us_nga_README.txt) เป็นสาธารณสมบัติ กริดใน `public/geoid.js` มาจาก [PROJ CDN](https://cdn.proj.org/us_nga_egm96_15.tif) ที่ระยะกริด 0.25° เก็บถึง 0.01 เมตร
- ไทล์แผนที่ [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) และไทล์ภูมิประเทศ [Mapzen / AWS Open Data](https://registry.opendata.aws/terrain-tiles/)
- [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) แจกจ่ายตามใบอนุญาต BSD-3-Clause สำเนาใบอนุญาตอยู่ที่ `dist/vendor/maplibre-LICENSE.txt`

โค้ดแอปใช้ใบอนุญาต MIT
