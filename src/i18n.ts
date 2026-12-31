import thailand from './thailand.json';

export type Locale = 'th' | 'en';
export type Choice = Locale | 'auto';
export const messages = {
  length15:{th:'15 วิ',en:'15 s'},
  length30:{th:'30 วิ',en:'30 s'},
  length60:{th:'1 นาที',en:'1 min'},
  length0:{th:'เวลาจริง',en:'Real time'},
  customCut:{th:'ปรับเอง',en:'Adjust'},
  portrait:{th:'แนวตั้ง 9:16',en:'Portrait 9:16'},
  landscape:{th:'แนวนอน 16:9',en:'Landscape 16:9'},
  firstTrip:{th:'ยังไม่มีทริปในเครื่อง',en:'No saved trips yet'},
  firstTripHint:{th:'แตะปุ่มแดงตรงกลางเพื่อเริ่มบันทึก เมื่อหยุดบันทึก ทริปจะปรากฏที่นี่',en:'Tap the red button to record. Your trip will appear here when you stop.'},
  oldTrip:{th:'ทริปเดิม',en:'Undated trips'},
  tripUnit:{th:'ทริป',en:'trips'},
  listTrips:{th:'ทริป',en:'Trips'},
  listGroups:{th:'กลุ่ม',en:'Groups'},
  listStats:{th:'สถิติ',en:'Stats'},
  noSavedStats:{th:'บันทึกหรือนำเข้าทริปเพื่อดูสถิติและจัดกลุ่ม',en:'Record or import a trip to see statistics and create groups.'},
  markerStyle:{th:'หมุดตำแหน่ง',en:'Map marker'},
  markerPaint:{th:'สีหมุด',en:'Marker color'},
  arrow:{th:'ลูกศร',en:'Arrow'},
  sedan:{th:'รถเก๋ง',en:'Sedan'},
  pickup:{th:'รถกระบะ',en:'Pickup'},
  motorcycle:{th:'มอเตอร์ไซค์ทั่วไป',en:'Motorcycle'},
  bigBike:{th:'บิ๊กไบค์',en:'Big bike'},
  emerald:{th:'เขียวมรกต',en:'Emerald'},
  ocean:{th:'น้ำเงิน',en:'Blue'},
  coral:{th:'แดง',en:'Red'},
  sunrise:{th:'เหลืองทอง',en:'Gold'},
  tangerine:{th:'ส้ม',en:'Orange'},
  violet:{th:'ม่วง',en:'Violet'},
  pink:{th:'ชมพู',en:'Pink'},
  snow:{th:'ขาว',en:'White'},
  carbon:{th:'เทาเข้ม',en:'Charcoal'},
  welcomeTitle:{th:'ทุกโค้งมีเรื่องเล่า',en:'Every turn tells a story'},
  welcomeBody:{th:'ดูความสูงและความชันระหว่างทาง บันทึกเส้นทางไว้ดูย้อนหลัง แล้วแชร์ทริปในแบบของคุณ',en:'See elevation and grade as you drive. Record your route, replay it and share the journey.'},
  welcomeGPS:{th:'ใช้ตำแหน่งเพื่อแสดงจุดที่คุณอยู่ ทริปจะเก็บในเครื่องเมื่อกดบันทึก',en:'Location shows where you are. Trips are saved on this device only when you press record.'},
  welcomeAlerts:{th:'การแจ้งเตือนจะแสดงสถานะระหว่างบันทึก',en:'Notifications show your recording status.'},
  welcomeWaiting:{th:'กำลังตรวจสิทธิ์…',en:'Checking permissions…'},
  welcomeNext:{th:'ดำเนินการต่อ',en:'Continue'},
  welcomeSkip:{th:'ไว้ทีหลัง',en:'Not now'},
  profileTab:{th:'กราฟ',en:'Profile'},
  replay:{th:'เล่นย้อนหลัง',en:'Replay'},
  playReplay:{th:'เล่น',en:'Play'},
  pauseReplay:{th:'พัก',en:'Pause'},
  shortReplay:{th:'ต้องมีจุด GPS ต่างเวลากันอย่างน้อยสองจุด',en:'Replay needs two GPS fixes with different times.'},
  profileLink:{th:'กราฟความสูง',en:'Elevation'},
  mode3d:{th:'ภูเขา 3D',en:'3D terrain'},
  modeRoute:{th:'เส้นทาง',en:'Route'},
  modeAlpha:{th:'โปร่งใส',en:'Overlay'},
  statsTitle:{th:'สถิติการเดินทาง',en:'Trip statistics'},
  flatReplay:{th:'ใช้เส้นทางบนพื้นเรียบ',en:'Use flat route'},
  camera_bearing:{th:'ทิศกล้อง',en:'Camera bearing'},
  camera_pitch:{th:'มุมกล้องจากแนวดิ่ง',en:'Tilt from vertical'},
  camera_distance:{th:'ระยะกล้อง',en:'Camera distance'},
  inTime:{th:'เข้า (วินาที)',en:'In (s)'},
  outTime:{th:'ออก (วินาที)',en:'Out (s)'},
  playSpeed:{th:'อัตราเล่น',en:'Playback rate'},
  clipLength:{th:'ความยาว',en:'Length'},
  invalidReplay:{th:'เลือกเวลาเข้าให้น้อยกว่าเวลาออกในช่วงที่ระบุ',en:'Choose an in point before the out point within this range'},
  terrainMissing:{th:'ภูมิประเทศในเครื่องไม่ครบ ลองลดระยะกล้อง ตัดช่วง หรือเลือกพื้นเรียบ',en:'Local terrain unavailable. Reduce camera distance, trim the range or choose the flat route.'},
  replayGap:{th:'ขาดสัญญาณ GPS',en:'GPS gap'},
  photoPreview:{th:'PNG ณ เวลากด · เส้นทางบนพื้นเรียบ ไม่มีภาพถนน',en:'PNG at capture time · Flat route without road tiles'},
  archiveOpen:{th:'เปิดหรือลากไฟล์ทริปมาวาง (.json หรือ .zip)',en:'Open or drop a trip (.json or .zip)'},
  archiveTemporary:{th:'ดูชั่วคราว ยังไม่เก็บในคลัง',en:'Temporary preview · Unsaved'},
  archivePoints:{th:'จุด',en:'points'},
  archiveAccuracy:{th:'ความคลาดเคลื่อน GPS',en:'GPS accuracy'},
  archiveSave:{th:'เก็บในคลัง',en:'Save to library'},
  archiveEdit:{th:'ZIP สำหรับตัดต่อ · ข้อมูลดิบ',en:'Editing ZIP · Raw data'},
  archivePrivacy:{th:'ข้อมูลดิบเปิดเผยพิกัดและเวลาทั้งเส้นทาง',en:'Raw data reveals all locations and times along your route.'},
  overlayMode:{th:'C · พื้นโปร่งใส',en:'C · Transparent overlay'},
  mapInset:{th:'แผนที่ย่อ',en:'Mini map'},
  mediaFormat:{th:'รูปแบบไฟล์',en:'Format'},
  mediaSize:{th:'ความละเอียด',en:'Resolution'},
  mediaCreate:{th:'สร้างไฟล์ในเครื่อง',en:'Render locally'},
  mediaCancel:{th:'ยกเลิกการสร้าง',en:'Cancel render'},
  mediaBusy:{th:'กำลังสร้างและตรวจไฟล์…',en:'Rendering and checking file…'},
  mediaSettings:{th:'เครื่องนี้เข้ารหัสที่ขนาดนี้ไม่ได้ ลองเลือกขนาดอื่นหรือเปลี่ยนรูปแบบ',en:'Encoder unavailable at this size. Try another size or format.'},
  mediaMemory:{th:'หน่วยความจำไม่พอ ลองเลือกขนาดเล็กลง',en:'Not enough memory. Try a smaller size.'},
  mediaDecode:{th:'ตรวจภาพ ขนาด เวลา หรือความโปร่งใสไม่ผ่าน ลองเลือกรูปแบบหรือขนาดอื่น',en:'Could not verify frames, size, timing or transparency. Try another format or size.'},
  mediaFailed:{th:'สร้างไฟล์ไม่ได้ ตรวจพื้นที่ว่างแล้วลองอีกครั้ง',en:'Render failed. Check free space and retry.'},
  gifLimit:{th:'GIF ต้องมีอย่างน้อย 2 เฟรมและไม่เกิน 15 วินาที ปรับช่วงหรืออัตราเล่นก่อนสร้าง',en:'GIF needs at least 2 frames and up to 15 seconds. Adjust range or playback rate.'},
  archivePrepare:{th:'เตรียมไฟล์',en:'Prepare file'},
  archiveShare:{th:'แชร์ผ่านระบบ',en:'Share via device'},
  archiveDownload:{th:'เบราว์เซอร์แชร์ไฟล์นี้ไม่ได้ ดาวน์โหลดแล้วแชร์จากแอปไฟล์',en:'This browser cannot share this file. Download it and share from your files app.'},
  archiveInvalid:{th:'ไฟล์เสียหรือข้อมูลทริปไม่ถูกต้อง',en:'Damaged file or invalid trip data.'},
  archiveSpace:{th:'ไฟล์เกินขนาดที่รองรับหรือพื้นที่ไม่พอ',en:'File exceeds the size limit or available space.'},
  archiveVersion:{th:'ไม่รองรับข้อมูลรุ่นนี้',en:'Unsupported trip or archive version.'},
  archiveMissing:{th:'ไม่มีข้อมูล GPS ต้องใช้ trip.json',en:'GPS data missing. Choose an archive containing trip.json.'},
  archiveCollision:{th:'รหัสทริปซ้ำแต่ข้อมูลต่างกัน ยังคงทริปเดิมไว้',en:'Same trip ID with different data. Original kept.'},
  archiveFailed:{th:'ทำรายการไม่ได้ ตรวจพื้นที่ว่างแล้วลองอีกครั้ง',en:'Operation failed. Check free space and try again.'},
  tripLibrary:{th:'เปิดและแชร์ · กลุ่มทริป สถิติ และแผนที่สะสม',en:'Open and share · Trip groups, statistics and route map'},
  tripGroups:{th:'กลุ่มทริป',en:'Trip groups'},
  groupName:{th:'ชื่อกลุ่ม',en:'Group name'},
  createGroup:{th:'จัดกลุ่มที่เลือก',en:'Group selected trips'},
  ungroupTrip:{th:'นำออกจากกลุ่ม',en:'Remove from group'},
  thaiMonth:{th:'เดือน (เวลาไทย)',en:'Month (Thai time)'},
  allTime:{th:'ทุกเดือน',en:'All time'},
  tripCount:{th:'จำนวนทริป',en:'Trips'},
  driveTime:{th:'เวลาขับ',en:'Drive time'},
  peakHeight:{th:'ความสูงสูงสุด',en:'Highest elevation'},
  steepest:{th:'ชันที่สุด',en:'Steepest grade'},
  ascent:{th:'ไต่สะสม',en:'Total ascent'},
  noMonthTrips:{th:'ไม่มีทริปในเดือนนี้',en:'No trips this month'},
  allThailand:{th:'แผนที่สะสมทั่วไทย',en:'Thailand route map'},
  fitTrips:{th:'ซูมดูเส้นทาง',en:'Fit to routes'},
  visits:{th:'จำนวนครั้งที่ผ่านต่อช่องสี',en:'Passes per map cell'},
  libraryLoading:{th:'กำลังอ่านทริป…',en:'Reading trips…'},
  libraryError:{th:'เปิดหรือแก้ไขกลุ่มไม่ได้ ลองปิดแล้วเปิดใหม่',en:'Could not load or update the library. Close and reopen to retry.'},
  gate:{th:'ด่านอุทยาน',en:'Park gate'},
  crossing:{th:'จุดตัดแนวเขต',en:'Boundary crossing'},
  unsurePark:{th:'แนวเขตไม่ชัดเจน',en:'Boundary uncertain'},
  nearbyPins:{th:'หมุดที่อยู่ใกล้กัน',en:'Pins close together'},
  previewPins:{th:'หมุดทดลอง',en:'Preview pins'},
  previewPark:{th:'เขตทดลอง',en:'Preview boundary'},
  mapSources:{th:'ที่มาแผนที่',en:'Map credits'},
  entrance:{th:'ทางเข้ารถ',en:'Vehicle entrance'},
  straightLine:{th:'ระยะทางตรง',en:'Straight line'},
  pinHours:{th:'วันและเวลาเปิด',en:'Opening hours'},
  pinFee:{th:'ค่าบริการ',en:'Fee'},
  pinClosed:{th:'ปิดแล้ว',en:'Closed'},
  pinUnknown:{th:'ไม่ทราบ',en:'Unknown'},
  editPin:{th:'เสนอแก้ไขหมุด',en:'Suggest an edit'},
  N: {th:'เหนือ', en:'North'},
  NE: {th:'ตะวันออกเฉียงเหนือ', en:'Northeast'},
  E: {th:'ตะวันออก', en:'East'},
  SE: {th:'ตะวันออกเฉียงใต้', en:'Southeast'},
  S: {th:'ใต้', en:'South'},
  SW: {th:'ตะวันตกเฉียงใต้', en:'Southwest'},
  W: {th:'ตะวันตก', en:'West'},
  NW: {th:'ตะวันตกเฉียงเหนือ', en:'Northwest'},
  bearing: {th:'ทิศทางการเดินทาง', en:'Direction of travel'},
  moving: {th:'รอทิศทางขณะรถเคลื่อนที่', en:'Move to get a heading'},
  waiting: {th:'รอทิศทางจาก GPS', en:'Waiting for GPS heading'},
  demo: {th:'ทริปจำลอง', en:'Demo trip'},
  trace: {th:'เริ่มบันทึกเพื่อวาดเส้นทางจาก GPS', en:'Start recording to draw your GPS route'},
  offline: {th:'ออฟไลน์', en:'Offline'},
  retry: {th:'โหลดแผนที่อีกครั้ง', en:'Reload map'},
  tip: {th:'บันทึกขาดช่วง? ลองแอป iOS หรือ Android', en:'Gaps? Try the iOS or Android app'},
  altitude: {th:'ความสูง (เมตร)', en:'Altitude (m)'},
  grade: {th:'ความชัน', en:'Grade'},
  profile: {th:'กราฟความสูงตามระยะทาง', en:'Elevation by distance'},
  stop: {th:'หยุด', en:'Stop'},
  start: {th:'เริ่ม', en:'Start'},
  follow: {th:'กลับไปยังตำแหน่งปัจจุบัน', en:'Recenter on my location'},
  mapTab: {th:'แผนที่',en:'Map'},
  myTrip: {th:'ทริปของฉัน',en:'My Trip'},
  more: {th:'อื่นๆ',en:'More'},
  settings: {th:'ตั้งค่า',en:'Settings'},
  fixesLabel: {th:'จุดที่บันทึก',en:'Recorded points'},
  tracking: {th:'กำลังบันทึก',en:'Recording'},
  locateFailed: {th:'หาตำแหน่งไม่ได้ โปรดตรวจสิทธิ์ GPS',en:'Location unavailable. Check GPS access.'},
  details: {th:'รายละเอียดทริป', en:'Trip details'},
  close: {th:'ปิด', en:'Close'},
  distance: {th:'ระยะทาง', en:'Distance'},
  km: {th:'กม.', en:'km'},
  terrain: {th:'แผนที่ภูมิประเทศ 3D', en:'3D terrain'},
  noMap: {th:'แสดงเฉพาะเส้นทาง GPS · แผนที่พื้นหลังใช้งานไม่ได้', en:'GPS route only · Background map unavailable'},
  ready: {th:'เปิดแอปออฟไลน์ได้', en:'Ready offline'},
  notReady: {th:'ยังไม่ยืนยันความพร้อมออฟไลน์', en:'Offline availability unconfirmed'},
  cache: {th:'เก็บเฉพาะภูมิประเทศที่เปิดดูในไทยตามพื้นที่ว่าง ถนนใช้เน็ต การเปิดแผนที่ออนไลน์จะแชร์บริเวณที่ดูกับผู้ให้บริการ', en:'Only viewed terrain in Thailand is cached as space allows. Roads need internet. Online maps share the area in view with map providers.'},
  history: {th:'ทริปในเครื่อง', en:'Trips on this device'},
  resume: {th:'บันทึกต่อ', en:'Resume'},
  finish: {th:'ปิดที่จุดสุดท้าย', en:'Finish at last point'},
  exitDemo: {th:'ออกจากทริปจำลอง', en:'Exit demo'},
  tryDemo: {th:'ลองทริปจำลอง', en:'Try demo'},
  deleteTrip: {th:'ลบทริปนี้', en:'Delete trip'},
  chart: {th:'กราฟความสูง', en:'Elevation chart'},
  elevation: {th:'ขึ้นลงตลอดทริป', en:'Elevation profile'},
  recorded: {th:'ความสูงตามระยะทางที่บันทึก', en:'Elevation over recorded distance'},
  empty: {th:'ต้องมีจุดที่วัดความสูงได้อย่างน้อย 2 จุด', en:'At least two altitude readings needed'},
  low: {th:'ต่ำสุด', en:'Low'},
  high: {th:'สูงสุด', en:'High'},
  safety: {th:'เริ่มบันทึกก่อนออกเดินทาง ให้ผู้โดยสารช่วยดูหน้าจอระหว่างขับ', en:'Start recording before driving. Have a passenger check the screen.'},
  saved: {th:'ทริปที่บันทึกไว้', en:'Saved trip'},
  idle: {th:'ยังไม่เปิด GPS', en:'GPS idle'},
  sample: {th:'ข้อมูลจำลอง', en:'Demo data'},
  last: {th:'ค่าล่าสุดที่วัดได้', en:'Last reading'},
  vertical: {th:'แนวดิ่ง', en:'Vertical'},
  model: {th:'จากแบบจำลองภูมิประเทศ', en:'Terrain estimate'},
  unavailable: {th:'อุปกรณ์ยังไม่มีค่าความสูง', en:'Altitude unavailable'},
  ground: {th:'ความสูงพื้นดินเหนือระดับน้ำทะเลโดยประมาณ', en:'Estimated ground elevation above sea level'},
  sea: {th:'เหนือระดับน้ำทะเลโดยประมาณ', en:'Approx. above sea level'},
  demoGps: {th:'GPS จำลอง', en:'Demo GPS'},
  interrupted: {th:'ทริปขาดช่วง · ดูเมนู', en:'Interrupted · See menu'},
  legacy: {th:'ทริปเดิม · ไม่มีเวลา เล่นย้อนหลังไม่ได้', en:'Legacy trip · No timestamps for replay'},
  gap: {th:'ขาดช่วง', en:'Interrupted'},
  otherTab: {th:'อีกแท็บกำลังบันทึก', en:'Another tab is recording'},
  precise: {th:'อนุญาตตำแหน่งที่แม่นยำในการตั้งค่าแอป', en:'Allow precise location in app settings'},
  nativeError: {th:'บันทึกไม่ได้ ตรวจพื้นที่ว่างและสิทธิ์ตำแหน่งของแอป', en:'Cannot record. Check storage and app location permissions.'},
  active: {th:'อีกแท็บกำลังบันทึก กรุณาหยุดที่แท็บนั้น', en:'Stop recording in the other tab first.'},
  webError: {th:'บันทึกไม่ได้ โปรดตรวจพื้นที่ว่างและสิทธิ์ของเว็บไซต์', en:'Cannot record. Check storage and site permissions.'},
  searching: {th:'กำลังหา GPS…', en:'Finding GPS…'},
  retryGps: {th:'กำลังหา GPS อีกครั้ง', en:'Retrying GPS'},
  appPermission: {th:'อนุญาตตำแหน่งที่แม่นยำในการตั้งค่าแอป แล้วกดเริ่มอีกครั้ง', en:'Allow precise location in app settings and press Start again.'},
  legacyCleanup: {th:'ลบต้นฉบับไม่ได้ ตรวจสอบข้อมูลและสิทธิ์พื้นที่เก็บข้อมูลของเว็บ แล้วลองอีกครั้ง', en:'Could not remove the original trip. Check site storage permissions and data, then retry.'},
  recordingGap: {th:'การบันทึกขาดช่วง ตรวจสิทธิ์ตำแหน่งและเปิด GPS', en:'Recording interrupted. Check location permissions and enable GPS.'},
  sitePermission: {th:'อนุญาตตำแหน่งที่การตั้งค่าเว็บไซต์ แล้วกดเริ่มอีกครั้ง', en:'Allow location in site settings and press Start again.'},
  lost: {th:'สิทธิ์บันทึกเปลี่ยนแท็บแล้ว', en:'Recording moved to another tab.'},
  noSpace: {th:'บันทึกไม่ได้ โปรดตรวจพื้นที่ว่างในเครื่อง', en:'Cannot record. Check device storage.'},
  https: {th:'เปิดเว็บด้วย HTTPS บนเบราว์เซอร์ที่รองรับ GPS', en:'Use HTTPS in a browser with GPS support.'},
  confirmDelete: {th:'ลบเฉพาะทริปที่เลือกออกจากคลังในเครื่องนี้?', en:'Delete the selected trip from this device?'},
  readError: {th:'อ่าน GPS ไม่ได้ กำลังลองใหม่', en:'GPS unavailable. Retrying.'},
  gpsLost: {th:'สัญญาณ GPS ขาดช่วง', en:'GPS signal lost'},
  migration: {th:'กู้ทริปเดิมไม่ได้ ยังเก็บต้นฉบับไว้', en:'Could not restore trip. Original retained.'},
  nativeStorage: {th:'เปิดคลังไม่ได้ ตรวจพื้นที่ว่างในเครื่อง', en:'Cannot open trips. Check storage.'},
  webStorage: {th:'เปิดคลังไม่ได้ ตรวจพื้นที่ว่างและสิทธิ์ของเว็บไซต์', en:'Cannot open trips. Check storage and site permissions.'},
  m: {th:'ม.', en:'m'},
  up: {th:'ขึ้นเขา', en:'Uphill'},
  down: {th:'ลงเขา', en:'Downhill'},
  flat: {th:'ค่อนข้างราบ', en:'Mostly flat'},
  waitGrade: {th:'รอระยะทางประมาณ 100 ม.', en:'Waiting for about 100 m'},
  speed: {th:'ความเร็ว', en:'Speed'},
  checkBuild:{th:'ตรวจสอบอัปเดต',en:'Check for updates'},
  checkingBuild:{th:'กำลังตรวจสอบ…',en:'Checking…'},
  updateReady:{th:'ดาวน์โหลด APK',en:'Download APK'},
  upToDate:{th:'ใช้รุ่นล่าสุดแล้ว',en:'Up to date'},
  updateFailed:{th:'ตรวจสอบไม่ได้ ลองใหม่เมื่อออนไลน์',en:'Unable to check. Retry when online.'},
  afterTrip:{th:'หยุดบันทึกก่อนอัปเดต',en:'Stop recording before updating'},
  theme: {th:'ธีม', en:'Theme'},
  light: {th:'สว่าง', en:'Light'},
  dark: {th:'มืด', en:'Dark'},
  themeHint: {th:'อัตโนมัติใช้ธีมจาก DoiDriver บน Android Auto ก่อน แล้วใช้เวลาพระอาทิตย์ขึ้นและตกตาม GPS หากยังไม่มีตำแหน่งจะใช้ธีมเครื่อง',en:'Automatic prioritizes the active Android Auto session, then follows sunrise and sunset at your GPS location, or the device theme until GPS is available.'},
  language: {th:'ภาษา', en:'Language'},
  auto: {th:'อัตโนมัติ', en:'Automatic'},
  areaPreview: {th:'ข้อมูลทดลอง ยังไม่ได้ตรวจภาคสนาม',en:'Preview · No field verification'},
  areaDownload: {th:'โหลดไว้ในเครื่อง',en:'Download'},
  areaFailed: {th:'อ่านหรือโหลดข้อมูลพื้นที่ไม่สำเร็จ ตรวจการเชื่อมต่อและพื้นที่ว่าง',en:'Area unavailable. Check the connection and device storage.'},
  about: {th:'เกี่ยวกับ', en:'About'},
  free: {th:'ฟรีตลอดไป ไม่มีโฆษณา เปิดซอร์ส', en:'Free forever. No ads. Open source.'},
  support: {th:'ทุกฟีเจอร์ฟรี ส่งออกไม่จำกัด การสนับสนุนครั้งเดียวหรือรายเดือนไม่ให้สิทธิพิเศษ รุ่นนี้ไม่มีระบบรับเงิน', en:'All features are free with unlimited exports. One-time or monthly support gives no extra benefits. This version accepts no payments.'},
  toilet: {th:'ห้องน้ำ', en:'Restrooms'},
  shops: {th:'จุดขายของและตลาด', en:'Shops and markets'},
  park: {th:'อุทยานแห่งชาติ', en:'National parks'},
  viewpoint: {th:'จุดชมวิว', en:'Viewpoints'},
  export: {th:'ส่งออก', en:'Export'},
  video: {th:'วิดีโอ', en:'Video'},
  photo: {th:'ภาพนิ่ง', en:'Photo'},
  raw: {th:'ข้อมูลดิบ', en:'Raw data'},
} satisfies Record<string,Record<Locale,string>>;

export function resolveLocale(choice: Choice, country: string | null, system: string): Locale {
  if (choice !== 'auto') return choice;
  return (country ? country.toUpperCase() === 'TH' : /^th(?:[-_]|$)/i.test(system)) ? 'th' : 'en';
}

// Natural Earth 1:10m v5.1.2, public domain. Source and extraction in README.
function inside(ring: number[][], lat: number, lon: number) {
  let hit = false;
  for (let i = 1; i < ring.length; i++) {
    const [x,y] = ring[i-1], [u,v] = ring[i];
    if ((y > lat) !== (v > lat) && lon < x + (lat-y) * (u-x) / (v-y)) hit = !hit;
  }
  return hit;
}

export function countryAt(lat: number, lon: number): 'TH' | 'other' | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180) return null;
  return thailand.some(([outer,...holes]) => inside(outer,lat,lon) &&
    !holes.some(hole=>inside(hole,lat,lon))) ? 'TH' : 'other';
}

const storageKey = 'doidriver-language';
function readChoice(): Choice {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === 'en' || saved === 'th') return saved;
  } catch { /* Storage may be disabled. */ }
  return 'auto';
}
let country: string | null = null;
export let choice = readChoice();
export let locale = resolveLocale(choice,country,globalThis.navigator?.language ?? 'en');

export function chooseLanguage(value: Choice) {
  choice = value;
  try { localStorage.setItem(storageKey,value); } catch { /* Keep this session's choice. */ }
  updateLanguage();
}

export function updateLanguage(location = country) {
  country = location;
  locale = resolveLocale(choice,country,navigator.language);
  const root = globalThis.document?.documentElement;
  if (root && root.lang !== locale) root.lang = locale;
}

export function t(key: string, language: Locale = locale): string {
  if (!Object.hasOwn(messages,key)) throw new Error('Unknown translation key ' + key);
  return messages[key as keyof typeof messages][language];
}
