import UserNotifications
import AppKit

// Two modes in one binary, because a notification's click can arrive
// minutes later, and macOS only delivers it to a process that's *still
// running* — confirmed live: a one-shot poster that already exited gets
// "The application 'beckon' is not open anymore" instead of the click.
//
// `-agent`: long-running. Owns the real UNUserNotificationCenter identity,
//           listens for post requests via DistributedNotificationCenter
//           (same-user local IPC, no socket code needed), and handles
//           clicks whenever they happen. Installed as its own LaunchAgent
//           so it's always alive — see scripts/build-notifier.sh.
// (default): one-shot poster. What the Node daemon actually calls: relays
//           -title/-subtitle/-message/-activate/-reuseCli/-reuseProject to
//           the agent via a distributed notification, then exits
//           immediately. Never holds the daemon open, never needs to stay
//           alive itself.

let POST_NOTIFICATION_NAME = Notification.Name("com.beckon.notifier.post")
let TITLE_KEY = "title"
let SUBTITLE_KEY = "subtitle"
let MESSAGE_KEY = "message"
let ACTIVATE_KEY = "activateBundleId"
let REUSE_CLI_KEY = "reuseCli"
let REUSE_PROJECT_KEY = "reuseProject"

final class NotificationAgent: NSObject, UNUserNotificationCenterDelegate {
    override init() {
        super.init()
        UNUserNotificationCenter.current().delegate = self
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, error in
            if !granted {
                FileHandle.standardError.write("beckon-notifier: notification permission not granted\n".data(using: .utf8)!)
            }
        }
        DistributedNotificationCenter.default().addObserver(
            self,
            selector: #selector(handlePostRequest(_:)),
            name: POST_NOTIFICATION_NAME,
            object: nil
        )
    }

    @objc func handlePostRequest(_ note: Notification) {
        guard let info = note.userInfo else { return }
        let content = UNMutableNotificationContent()
        content.title = (info[TITLE_KEY] as? String) ?? "beckon"
        content.subtitle = (info[SUBTITLE_KEY] as? String) ?? ""
        content.body = (info[MESSAGE_KEY] as? String) ?? ""
        content.sound = .default
        var userInfo: [String: Any] = [:]
        if let bundleId = info[ACTIVATE_KEY] as? String { userInfo[ACTIVATE_KEY] = bundleId }
        if let cli = info[REUSE_CLI_KEY] as? String, let project = info[REUSE_PROJECT_KEY] as? String {
            userInfo[REUSE_CLI_KEY] = cli
            userInfo[REUSE_PROJECT_KEY] = project
        }
        content.userInfo = userInfo
        let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            if let error = error {
                FileHandle.standardError.write("beckon-notifier: add() failed: \(error)\n".data(using: .utf8)!)
            }
        }
    }

    // Prefers reusing the exact window (via the editor's own CLI, e.g.
    // `code -r <path>` — no Accessibility permission needed, it's just a
    // subprocess) and falls back to generically activating the app if that
    // isn't available or fails to launch.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let userInfo = response.notification.request.content.userInfo
        let bundleId = userInfo[ACTIVATE_KEY] as? String

        if let cli = userInfo[REUSE_CLI_KEY] as? String, let project = userInfo[REUSE_PROJECT_KEY] as? String {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: cli)
            process.arguments = ["-r", project]
            do {
                try process.run()
                completionHandler()
                return
            } catch {
                FileHandle.standardError.write("beckon-notifier: reuse-window CLI failed, falling back to app activation: \(error)\n".data(using: .utf8)!)
            }
        }

        if let bundleId = bundleId {
            let workspace = NSWorkspace.shared
            if let url = workspace.urlForApplication(withBundleIdentifier: bundleId) {
                workspace.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration())
            }
        }
        completionHandler()
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound])
    }
}

func postOneShot(
    title: String, subtitle: String, message: String,
    activateBundleId: String?, reuseCli: String?, reuseProject: String?
) {
    var userInfo: [String: Any] = [TITLE_KEY: title, SUBTITLE_KEY: subtitle, MESSAGE_KEY: message]
    if let activateBundleId = activateBundleId { userInfo[ACTIVATE_KEY] = activateBundleId }
    if let reuseCli = reuseCli, let reuseProject = reuseProject {
        userInfo[REUSE_CLI_KEY] = reuseCli
        userInfo[REUSE_PROJECT_KEY] = reuseProject
    }
    DistributedNotificationCenter.default().postNotificationName(
        POST_NOTIFICATION_NAME,
        object: nil,
        userInfo: userInfo,
        deliverImmediately: true
    )
}

// --- CLI args ---
var isAgent = false
var title = "beckon"
var subtitle = ""
var message = ""
var activateBundleId: String?
var reuseCli: String?
var reuseProject: String?

let args = CommandLine.arguments
var i = 1
while i < args.count {
    switch args[i] {
    case "-agent": isAgent = true
    case "-title": if i + 1 < args.count { title = args[i + 1]; i += 1 }
    case "-subtitle": if i + 1 < args.count { subtitle = args[i + 1]; i += 1 }
    case "-message": if i + 1 < args.count { message = args[i + 1]; i += 1 }
    case "-activate": if i + 1 < args.count { activateBundleId = args[i + 1]; i += 1 }
    case "-reuseCli": if i + 1 < args.count { reuseCli = args[i + 1]; i += 1 }
    case "-reuseProject": if i + 1 < args.count { reuseProject = args[i + 1]; i += 1 }
    default: break
    }
    i += 1
}

// Held at global scope, not a local in the `if isAgent` branch below:
// UNUserNotificationCenter.delegate is a weak reference, so a local
// binding going out of scope (the compiler already warned about exactly
// this) risks ARC deallocating the agent and silently dropping the
// delegate mid-run.
var runningAgent: NotificationAgent?

if isAgent {
    let app = NSApplication.shared
    runningAgent = NotificationAgent()
    app.setActivationPolicy(.accessory) // LSUIElement-style: no Dock icon, but still a real running app
    app.run()
} else {
    postOneShot(
        title: title, subtitle: subtitle, message: message,
        activateBundleId: activateBundleId, reuseCli: reuseCli, reuseProject: reuseProject
    )
    // DistributedNotificationCenter delivery is local IPC, not truly
    // synchronous — give it a moment to actually reach the agent before
    // this process (and its connection) goes away.
    Thread.sleep(forTimeInterval: 0.3)
}
