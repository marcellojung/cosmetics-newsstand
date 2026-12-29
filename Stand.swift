import Cocoa
import WebKit

let title = "화장품 뉴스 스탠드"
let files = FileManager.default
let assets = Bundle.main.resourceURL!
let folder = files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("CosmeticsNewsstand")
let archive = folder.appendingPathComponent("archive.json")
let jobName = "local.cosmeticsnewsstand.daily"
let agent = files.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents/\(jobName).plist")
let domain = "gui/\(getuid())"

func readArchive(_ url: URL) -> [String:Any]? {
    guard let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONSerialization.jsonObject(with: data) as? [String:Any]
}

func arguments(_ force: Bool = false) -> [String] {
    let python = (try? String(contentsOf: assets.appendingPathComponent("python.txt"), encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return [python, "-B", assets.appendingPathComponent("collector.py").path] + (force ? ["--force"] : [])
}

func run(_ args: [String]) throws -> Bool {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: args[0])
    process.arguments = Array(args.dropFirst())
    process.standardOutput = FileHandle.nullDevice
    try process.run()
    process.waitUntilExit()
    return process.terminationStatus == 0
}

// The background job reads only the packaged scripts, outside Documents.
func backgroundArguments() throws -> [String] {
    let sourceDir = folder.appendingPathComponent("Reader",isDirectory:true)
    try files.createDirectory(at:sourceDir, withIntermediateDirectories:true)
    for name in ["press.py","notices.py","sanctions.py","collector.py"] {
        let data = try Data(contentsOf:assets.appendingPathComponent(name))
        let destination = sourceDir.appendingPathComponent(name)
        if (try? Data(contentsOf:destination)) != data {
            try data.write(to:destination, options:.atomic)
        }
    }
    return [arguments()[0],"-B",sourceDir.appendingPathComponent("collector.py").path]
}

func toggleSchedule() throws {
    if files.fileExists(atPath: agent.path) {
        _ = try run(["/bin/launchctl", "bootout", domain + "/" + jobName])
        try files.removeItem(at: agent)
    } else {
        try files.createDirectory(at: agent.deletingLastPathComponent(), withIntermediateDirectories: true)
        let job: [String:Any] = ["Label":jobName, "ProgramArguments":try backgroundArguments(), "RunAtLoad":true,
            "StartCalendarInterval":["Hour":6,"Minute":0], "StartInterval":3600, "ProcessType":"Background"]
        let data = try PropertyListSerialization.data(fromPropertyList:job, format:.xml, options:0)
        try data.write(to:agent, options:.atomic)
        do {
            if try !run(["/bin/launchctl","bootstrap",domain,agent.path]) { throw CocoaError(.fileWriteUnknown) }
        } catch {
            try? files.removeItem(at:agent)
            throw error
        }
    }
}

final class Delegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var busy = false
    var lastCheck = Date.distantPast
    var checkedAt: Date?
    var ready = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        if files.fileExists(atPath:agent.path) { _ = try? backgroundArguments() }
        let main = NSMenu()
        let file = NSMenu()
        file.addItem(withTitle:"창 닫기", action:#selector(NSWindow.performClose(_:)), keyEquivalent:"w")
        file.addItem(withTitle:"\(title) 종료", action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q")
        main.addItem(withTitle:"", action:nil, keyEquivalent:"").submenu = file
        let edit = NSMenu(title:"편집")
        for (name,action,key) in [("실행 취소","undo:","z"),("오려두기","cut:","x"),("복사","copy:","c"),("붙여넣기","paste:","v"),("전체 선택","selectAll:","a")] {
            edit.addItem(withTitle:name, action:NSSelectorFromString(action), keyEquivalent:key)
        }
        main.addItem(withTitle:"", action:nil, keyEquivalent:"").submenu = edit
        NSApp.mainMenu = main
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name:"stand")
        let screen = NSScreen.main?.visibleFrame.size ?? CGSize(width:1280,height:850)
        let rect = NSRect(x:0,y:0,width:min(screen.width-35,1400),height:min(screen.height-65,950))
        web = WKWebView(frame:rect, configuration:config)
        web.navigationDelegate = self
        window = NSWindow(contentRect:rect, styleMask:[.titled,.closable,.miniaturizable,.resizable], backing:.buffered, defer:false)
        window.title = title
        window.minSize = NSSize(width:390,height:500)
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        let root = assets.appendingPathComponent("web")
        web.loadFileURL(root.appendingPathComponent("index.html"), allowingReadAccessTo:root)
        Timer.scheduledTimer(withTimeInterval:60, repeats:true) { [weak self] _ in self?.check() }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector:#selector(check), name:NSWorkspace.didWakeNotification, object:nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.isFileURL && url.standardizedFileURL == assets.appendingPathComponent("web/index.html").standardizedFileURL {
            decisionHandler(.allow)
        } else {
            if action.navigationType == .linkActivated && ["http","https"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        }
    }

    func display() {
        let db = readArchive(archive) ?? readArchive(assets.appendingPathComponent("empty.json")) ?? [:]
        checkedAt = (try? files.attributesOfItem(atPath:archive.path))?[.modificationDate] as? Date
        web.callAsyncJavaScript("window.receive(data, running, schedule)", arguments:[
            "data":db,"running":busy,"schedule":files.fileExists(atPath:agent.path)], in:nil, in:.page, completionHandler:nil)
    }

    @objc func check() {
        guard ready && !busy else { return }
        let modified = (try? files.attributesOfItem(atPath:archive.path))?[.modificationDate] as? Date
        if checkedAt != modified { display() }
        var calendar = Calendar(identifier:.gregorian)
        calendar.timeZone = TimeZone(identifier:"Asia/Seoul")!
        let now = Date()
        let six = calendar.startOfDay(for:now).addingTimeInterval(6*3600)
        if now.timeIntervalSince(lastCheck) >= 3600 || (lastCheck < six && now >= six) {
            refresh(false)
        }
    }

    func refresh(_ force:Bool, monitoring:Bool = false) {
        guard !busy else { return }
        busy = true
        if !monitoring { lastCheck = Date() }
        display()
        DispatchQueue.global(qos:.utility).async {
            let ok = (try? run(arguments(force) + ["--foreground"] + (monitoring ? ["--monitor"] : []))) == true
            DispatchQueue.main.async {
                self.busy = false
                self.display()
                if !ok { self.web.evaluateJavaScript("window.problem('수집기를 실행하지 못했습니다. 앱을 다시 빌드해 주세요.')") }
                else if force { self.web.evaluateJavaScript("toast(failed ? '수집 현황에서 실패한 출처를 확인해 주세요.' : '오늘 호를 갱신했습니다.')") }
            }
            if ok { _ = try? run(arguments() + ["--backfill"]) }
        }
    }

    func lookup(_ number:String) {
        guard number.range(of:"^[0-9]{1,18}$", options:.regularExpression) != nil else { return }
        DispatchQueue.global(qos:.utility).async {
            let process = Process()
            let pipe = Pipe()
            process.executableURL = URL(fileURLWithPath:arguments()[0])
            process.arguments = ["-B",assets.appendingPathComponent("collector.py").path,"--detail",number]
            process.standardOutput = pipe
            process.standardError = FileHandle.nullDevice
            var fields: [String:String] = [:]
            do {
                try process.run()
                let result = pipe.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()
                if process.terminationStatus == 0 {
                    fields = try JSONSerialization.jsonObject(with:result) as? [String:String] ?? [:]
                }
            } catch { /* The UI keeps the original detail link available. */ }
            let response = fields
            DispatchQueue.main.async {
                self.web.callAsyncJavaScript("window.receiveDetail(number, fields)",
                    arguments:["number":number, "fields":response],in:nil,in:.page,completionHandler:nil)
            }
        }
    }

    func userContentController(_ userContentController:WKUserContentController, didReceive message:WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true else { return }
        if let body = message.body as? [String:String], let number = body["detail"] {
            lookup(number)
            return
        }
        switch message.body as? String {
        case "ready": ready = true; display(); check()
        case "refresh": refresh(true)
        case "monitor": refresh(false, monitoring:true)
        case "schedule":
            do { try toggleSchedule(); display(); web.evaluateJavaScript("dialog('sources')") }
            catch { web.evaluateJavaScript("window.problem('자동 수집 설정에 실패했습니다. 로그인 항목 권한을 확인해 주세요.')") }
        default: break
        }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool { true }
}

let app = NSApplication.shared
let delegate = Delegate()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
