# DoiDriver-ขับดอย

**ฟรีตลอดไป ไม่มีโฆษณา เปิดซอร์ส · Free forever. No ads. Open source.**

ใช้ได้ครบทุกฟีเจอร์ ส่งออกไม่จำกัด การสนับสนุนครั้งเดียวหรือรายเดือนไม่ให้สิทธิพิเศษ รุ่นนี้ไม่มีระบบรับเงิน
All features are free with unlimited exports. One-time or monthly support gives no extra benefits. This version accepts no payments.

เลือก **••• → ภาษา** เพื่อใช้ไทยหรืออังกฤษแม้ออฟไลน์ โหมดอัตโนมัติใช้ภาษาระบบก่อน แล้วใช้ไทยเมื่อพิกัด GPS ที่ได้รับอนุญาตอยู่ในไทย นอกไทยใช้ภาษาอังกฤษ การเปลี่ยนภาษาไม่เปิด GPS เพิ่ม
Use **••• → Language** to override automatic selection offline. Automatic uses Thai on Thai systems and English otherwise until a live location is available. The country check runs on-device.

The approximate border in `src/thailand.json` is for language selection only. Small islands and points near borders may be misclassified. Source [Natural Earth 1:10m Admin 0 v5.1.2](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_10m_admin_0_countries.geojson) ([public domain](https://www.naturalearthdata.com/about/terms-of-use/)). Extract the THA feature by ADM0_A3 and save its MultiPolygon coordinates rounded to five decimal places. Noto Sans and Noto Sans Thai ship with their OFL licenses in `vendor/`.

เว็บสำหรับบันทึกเส้นทางเที่ยวดอยบนมือถือ ดูความสูง ความชัน ความเร็ว และกราฟตามระยะทาง

- เริ่มบันทึกก่อนออกเดินทาง แล้วอนุญาตให้เบราว์เซอร์เข้าถึงตำแหน่ง ใช้ปุ่ม **ลองทริปจำลอง** เพื่อดูตัวอย่างโดยไม่เปิด GPS
- เปิดเว็บออนไลน์ครั้งแรกเพื่อดาวน์โหลดแอป เมื่อเน็ตขาด หน้าปัด เส้นทางจาก GPS กราฟ และผู้ช่วยถามข้อมูลทริปยังใช้จากเครื่องได้ แผนที่พื้นหลังและภูมิประเทศ 3D ต้องใช้เน็ต
- แชทคือผู้ช่วยตอบจากข้อมูลทริปในเครื่อง เช่น ความสูงและความชัน ไม่มีบัญชี ระบบส่งข้อความระหว่างผู้ใช้ หรือบริการ AI ภายนอก
- เส้นทางทริปล่าสุดเก็บในเบราว์เซอร์ของเครื่องนั้น ผู้ให้บริการแผนที่ได้รับคำขอไทล์ตามพื้นที่ที่เปิดดู ทริปจำลองไม่ทับข้อมูล GPS
- เปิดเว็บไว้ด้านหน้าเพื่อบันทึกอย่างต่อเนื่อง ระบบปฏิบัติการอาจพัก GPS เมื่อสลับแอปหรือล็อกหน้าจอ

## พัฒนา

ต้องใช้ Node.js 22 ขึ้นไป

    npm ci
    npm test
    npm run build
    python -m http.server 8762 --directory dist

เปิด http://localhost:8762 ในเบราว์เซอร์ สำหรับมือถือที่เข้าผ่านเครือข่ายต้องใช้ HTTPS เพื่อเปิด GPS และ Service Worker ค่า build สำหรับ Vercel อยู่ใน vercel.json

## ข้อมูลความสูง

แอปหักค่าระดับจีออยด์ EGM96 ออกจากความสูง WGS84 ของเบราว์เซอร์ เพื่อประมาณความสูงเหนือระดับน้ำทะเลในช่วง 4–24°N, 92–108°E แบบออฟไลน์ จุดข้อมูลความสูงที่ขาดจะเว้นช่วงในกราฟ ความชันคำนวณจากจุด GPS ที่ยอมรับในช่วงประมาณ 90–250 เมตร หากอุปกรณ์ไม่มีค่าความสูง แอปอาจแสดงความสูงพื้นดินจากแผนที่ที่โหลดไว้ และระบุแหล่งที่มาแยกจาก GPS

- ข้อมูลจีออยด์ [NGA EGM96](https://github.com/OSGeo/PROJ-data/blob/master/us_nga/us_nga_README.txt) เป็นสาธารณสมบัติ กริดใน `public/geoid.js` มาจาก [PROJ CDN](https://cdn.proj.org/us_nga_egm96_15.tif) ที่ระยะกริด 0.25° เก็บถึง 0.01 เมตร
- ไทล์แผนที่ [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) และไทล์ภูมิประเทศ [Mapzen / AWS Open Data](https://registry.opendata.aws/terrain-tiles/)
- [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) แจกจ่ายตามใบอนุญาต BSD-3-Clause สำเนาใบอนุญาตอยู่ที่ `dist/vendor/maplibre-LICENSE.txt`

โค้ดแอปใช้ใบอนุญาต MIT
