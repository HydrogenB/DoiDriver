import Capacitor
import UIKit
import CoreLocation
import JavaScriptCore
import SQLite3
import Photos

class DriveController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(RecorderPlugin())
    }
}

@objc(RecorderPlugin)
public class RecorderPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RecorderPlugin"
    public let jsName = "DoiRecorder"
    public let pluginMethods = [CAPPluginMethod(name: "execute", returnType: CAPPluginReturnPromise)]

    private let shareQueue = DispatchQueue(label:"org.doidriver.share")
    private var shares = [UUID:(URL,UInt64)]()

    private func share(_ call: CAPPluginCall) {
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent("DoiDriverShare")
        do {
            guard let token = UUID(uuidString:call.getString("token") ?? "") else { throw Failure.storage }
            switch call.getString("op") {
            case "shareStart":
                guard let name = call.getString("name"),
                      name.range(of:"^[a-zA-Z0-9_-][a-zA-Z0-9_. -]{0,119}$",options:.regularExpression) != nil,
                      let size = call.getInt("size"), size >= 0 else { throw Failure.storage }
                try fm.createDirectory(at:root,withIntermediateDirectories:true)
                for dir in try fm.contentsOfDirectory(at:root,includingPropertiesForKeys:[.contentModificationDateKey]) {
                    if let date = try dir.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate,
                       date.timeIntervalSinceNow < -86400 { try? fm.removeItem(at:dir) }
                }
                let dir = root.appendingPathComponent(token.uuidString)
                try fm.createDirectory(at:dir,withIntermediateDirectories:false)
                let file = dir.appendingPathComponent(name)
                try Data().write(to:file)
                shares[token] = (file,UInt64(size))
            case "shareChunk":
                guard let (file,size) = shares[token], let encoded = call.getString("data"),
                      let bytes = Data(base64Encoded:encoded), bytes.count <= 262144 else { throw Failure.storage }
                let handle = try FileHandle(forWritingTo:file)
                defer { try? handle.close() }
                let offset = try handle.seekToEnd()
                guard offset + UInt64(bytes.count) <= size else { throw Failure.storage }
                try handle.write(contentsOf:bytes)
            case "shareCancel":
                if let (file,_) = shares.removeValue(forKey:token) { try? fm.removeItem(at:file.deletingLastPathComponent()) }
            case "shareSave":
                guard let (file,size) = shares[token],
                      let actual = try file.resourceValues(forKeys:[.fileSizeKey]).fileSize,
                      UInt64(actual) == size,
                      let type = call.getString("type"),
                      ["image/png","video/mp4"].contains(type) else { throw Failure.storage }
                shares.removeValue(forKey:token)
                PHPhotoLibrary.requestAuthorization(for:.addOnly) { status in
                    guard status == .authorized || status == .limited else {
                        try? fm.removeItem(at:file.deletingLastPathComponent())
                        call.reject("mediaPermission")
                        return
                    }
                    PHPhotoLibrary.shared().performChanges({
                        let request = PHAssetCreationRequest.forAsset()
                        request.addResource(with:type == "video/mp4" ? .video : .photo,fileURL:file,options:nil)
                    },completionHandler:{ success,_ in
                        try? fm.removeItem(at:file.deletingLastPathComponent())
                        if success { call.resolve() } else { call.reject("share") }
                    })
                }
                return
            case "shareOpen":
                guard let (file,size) = shares[token],
                      let actual = try file.resourceValues(forKeys:[.fileSizeKey]).fileSize,
                      UInt64(actual) == size else { throw Failure.storage }
                shares.removeValue(forKey:token)
                DispatchQueue.main.async {
                    guard let vc = self.bridge?.viewController, vc.presentedViewController == nil else {
                        try? fm.removeItem(at:file.deletingLastPathComponent())
                        call.reject("share")
                        return
                    }
                    let sheet = UIActivityViewController(activityItems:[file],applicationActivities:nil)
                    sheet.popoverPresentationController?.sourceView = vc.view
                    sheet.popoverPresentationController?.sourceRect = vc.view.bounds
                    sheet.completionWithItemsHandler = { _,_,_,error in
                        try? fm.removeItem(at:file.deletingLastPathComponent())
                        if error != nil { call.reject("share") } else { call.resolve() }
                    }
                    vc.present(sheet,animated:true)
                }
                return
            default: throw Failure.storage
            }
            call.resolve()
        } catch { call.reject("share") }
    }

    @objc func execute(_ call: CAPPluginCall) {
        if call.getString("op")?.hasPrefix("share") == true {
            shareQueue.async { self.share(call) }
            return
        }
        DispatchQueue.main.async {
            if call.getString("op") == "locationPermission" {
                let status = CLLocationManager().authorizationStatus
                call.resolve(["granted": status == .authorizedWhenInUse || status == .authorizedAlways])
            } else {
                Recorder.shared.execute(call)
            }
        }
    }
}

private enum Failure: Error { case storage, active }

// This instance belongs to the process, never to a particular bridge or scene.
// Core Location delegate calls and bridge requests are serialized on the main run loop.
private final class Recorder: NSObject, CLLocationManagerDelegate {
    static let shared = Recorder()
    private var store: Store?
    private var manager: CLLocationManager?
    private var pending: CAPPluginCall?
    private var generation: String?
    private var tripId: String?

    private func run(_ command: [String: Any]) throws -> [String: Any] {
        if store == nil { store = try Store() }
        guard let store = store else { throw Failure.storage }
        return try store.run(command)
    }

    func execute(_ call: CAPPluginCall) {
        guard let op = call.getString("op"),
              ["status","authorize","start","stop","changes","readTrip","page","list","remove","closeInterrupted","importPage","importCommit","importClear"].contains(op)
        else { call.reject("unsupported"); return }
        if op == "authorize" && generation != nil { call.resolve(); return }
        if (op == "start" || op == "authorize") && generation == nil {
            guard pending == nil else { call.reject("active"); return }
            let gps = CLLocationManager()
            manager = gps
            gps.delegate = self
            if gps.authorizationStatus == .notDetermined {
                pending = call
                gps.requestWhenInUseAuthorization()
                return
            }
            guard authorized(gps) else { releaseGPS(); call.reject("permission"); return }
        }
        submit(call)
    }

    private func submit(_ call: CAPPluginCall) {
        if call.getString("op") == "authorize" {
            releaseGPS()
            call.resolve()
            return
        }
        do {
            guard let options = call.options as? [String: Any] else { throw Failure.storage }
            let result = try run(options)
            if let token = result["generation"] as? String, let gps = manager {
                tripId = result["tripId"] as? String
                generation = token
                gps.desiredAccuracy = kCLLocationAccuracyBestForNavigation
                gps.activityType = .automotiveNavigation
                gps.pausesLocationUpdatesAutomatically = false
                gps.allowsBackgroundLocationUpdates = true
                gps.showsBackgroundLocationIndicator = true
                gps.startUpdatingLocation()
            } else if result["stopped"] as? Bool == true ||
                        (generation == nil && call.getString("op") == "start") {
                releaseGPS()
            }
            call.resolve(result)
        } catch {
            // The main run loop serializes this fence with every GPS callback.
            if call.getString("op") == "stop", call.getString("id") == tripId {
                interrupt("storage")
            }
            if generation == nil && pending == nil { releaseGPS() }
            call.reject((error as? Failure) == .active ? "active" : "storage")
        }
    }

    private func authorized(_ gps: CLLocationManager) -> Bool {
        return gps.accuracyAuthorization == .fullAccuracy &&
            (gps.authorizationStatus == .authorizedWhenInUse || gps.authorizationStatus == .authorizedAlways)
    }

    private func releaseGPS() {
        manager?.stopUpdatingLocation()
        manager?.delegate = nil
        manager = nil
        generation = nil
        tripId = nil
    }

    private func interrupt(_ reason: String) {
        guard let token = generation else { return }
        releaseGPS()
        do { _ = try run(["op":"interrupt","generation":token,"reason":reason]) }
        catch { store = nil } // Next open recovers an abandoned writer.
    }

    func locationManagerDidChangeAuthorization(_ gps: CLLocationManager) {
        guard gps === manager, gps.authorizationStatus != .notDetermined else { return }
        if let call = pending {
            pending = nil
            if authorized(gps) { submit(call) }
            else { releaseGPS(); call.reject("permission") }
        } else if !authorized(gps) { interrupt("permission") }
    }

    func locationManager(_ gps: CLLocationManager, didFailWithError error: Error) {
        guard gps === manager else { return }
        if (error as? CLError)?.code == .denied { interrupt("permission") }
        else if (error as? CLError)?.code != .locationUnknown { interrupt("interrupted") }
    }

    func locationManager(_ gps: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard gps === manager, let token = generation else { return }
        guard authorized(gps) else { interrupt("permission"); return }
        for location in locations where location.horizontalAccuracy >= 0 {
            var fix: [String: Any] = [
                "lat":location.coordinate.latitude, "lon":location.coordinate.longitude,
                "utcMs":Int64(location.timestamp.timeIntervalSince1970 * 1000),
                "accuracyM":location.horizontalAccuracy, "altitudeRef":"MSL"
            ]
            if location.verticalAccuracy >= 0 {
                fix["altitudeM"] = location.altitude
                fix["verticalAccuracyM"] = location.verticalAccuracy
            }
            if location.course >= 0 { fix["headingDeg"] = location.course }
            if location.speed >= 0 { fix["speedMps"] = location.speed }
            do { _ = try run(["op":"location","generation":token,"fix":fix]) }
            catch { interrupt("storage"); return }
        }
    }
}

private final class Store {
    private var db: OpaquePointer?
    private let js: JSContext

    init() throws {
        guard let context = JSContext(),
              let url = Bundle.main.url(forResource:"recorder-core",withExtension:"js",subdirectory:"public")
        else { throw Failure.storage }
        js = context
        var dir = try FileManager.default.url(for:.applicationSupportDirectory, in:.userDomainMask,
                                               appropriateFor:nil, create:true).appendingPathComponent("Recorder")
        try FileManager.default.createDirectory(at:dir, withIntermediateDirectories:true,
            attributes:[.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication])
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try dir.setResourceValues(values)
        guard sqlite3_open(dir.appendingPathComponent("trips.db").path, &db) == SQLITE_OK else {
            throw Failure.storage
        }
        let sql: @convention(block) (String,String) -> String = { [weak self] query, params in
            // A non-JSON result aborts JS dispatch and rolls back the entire transaction.
            (try? self?.statement(query,params)) ?? "error"
        }
        js.setObject(sql, forKeyedSubscript:"sql" as NSString)
        js.evaluateScript(try String(contentsOf:url, encoding:.utf8))
        guard js.exception == nil else { throw Failure.storage }
        _ = try run(["op":"boot"])
    }
    deinit { sqlite3_close(db) }

    private func statement(_ query: String, _ params: String) throws -> String {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, query, -1, &stmt, nil) == SQLITE_OK else { throw Failure.storage }
        defer { sqlite3_finalize(stmt) }
        let args = try JSONDecoder().decode([String].self, from:Data(params.utf8))
        for (index,value) in args.enumerated() {
            guard sqlite3_bind_text(stmt, Int32(index+1), value, -1,
                    unsafeBitCast(-1, to:sqlite3_destructor_type.self)) == SQLITE_OK else { throw Failure.storage }
        }
        var rows = [String]()
        while true {
            switch sqlite3_step(stmt) {
            case SQLITE_ROW:
                guard let value = sqlite3_column_text(stmt,0) else { throw Failure.storage }
                rows.append(String(cString:value))
            case SQLITE_DONE: return String(decoding:try JSONEncoder().encode(rows), as:UTF8.self)
            default: throw Failure.storage
            }
        }
    }

    func run(_ input: [String: Any]) throws -> [String: Any] {
        var command = input
        command["source"] = "ios"
        command["uuid"] = UUID().uuidString
        command["now"] = Int64(Date().timeIntervalSince1970 * 1000)
        let args = String(decoding:try JSONSerialization.data(withJSONObject:command), as:UTF8.self)
        guard sqlite3_exec(db,"BEGIN IMMEDIATE",nil,nil,nil) == SQLITE_OK else { throw Failure.storage }
        do {
            js.exception = nil
            let value = js.objectForKeyedSubscript("Recorder")?.invokeMethod("dispatch",withArguments:[args])
            if let error = js.exception {
                throw error.toString() == "Error: active" ? Failure.active : Failure.storage
            }
            guard let output = value?.toString(),
                  let result = try JSONSerialization.jsonObject(with:Data(output.utf8)) as? [String: Any],
                  sqlite3_exec(db,"COMMIT",nil,nil,nil) == SQLITE_OK else { throw Failure.storage }
            return result
        } catch {
            sqlite3_exec(db,"ROLLBACK",nil,nil,nil)
            throw error
        }
    }
}
