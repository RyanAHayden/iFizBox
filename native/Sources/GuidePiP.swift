// The floating guide (F630): a picture-in-picture window over Settings that shows which row to tap, one step after
// another. No video files: each frame is drawn here from the step data and shown on an AVSampleBufferDisplayLayer.
//   guide.start {steps, tag?} -> {supported, active}; supported false where the window can't start: go on without it.
//                            tag "pairing": the running idevice.pair shows its code in it and closes it (F631)
//   guide.update {steps}  -> {supported, active}; new steps for a window that is up, else nothing happens
//   guide.stop            -> {supported, active}
//   guide.status          -> {supported, active}
//   step: {header?, rows?: [string], mark?: index into rows, caption?, code?}
// Call guide.start before opening Settings: iOS starts the window only while the app is in front. Closing the window
// or coming back to the app ends it. The part above `canImport(AVKit)` is Foundation only (native/test_guidepip.py).
import Foundation

struct GuideStep: Equatable {
    var header = ""
    var rows: [String] = [] // only the marked row's text is drawn; the others are grey placeholders
    var mark: Int?
    var caption = ""
    var code = ""
}

enum GuideSteps {
    static let seconds = 2.5 // each step shows this long, then the next; after the last, the first again
    static let maxSteps = 20, maxRows = 12

    // How many rows fit above the caption: a code takes the room of two.
    static func shownRows(_ s: GuideStep) -> Int { s.code.isEmpty ? 5 : 3 }

    // nil when the list isn't usable: not 1...maxSteps steps, a field of the wrong type, a mark outside its rows, or
    // a step with nothing to show.
    static func parse(_ v: Any?) -> [GuideStep]? {
        guard let list = v as? [Any], (1...maxSteps).contains(list.count) else { return nil }
        var steps: [GuideStep] = []
        for item in list {
            guard let d = item as? [String: Any] else { return nil }
            var s = GuideStep()
            for (key, path) in [("header", \GuideStep.header), ("caption", \GuideStep.caption), ("code", \GuideStep.code)] {
                guard let value = d[key], !(value is NSNull) else { continue }
                guard let text = value as? String else { return nil }
                s[keyPath: path] = text
            }
            if let value = d["rows"], !(value is NSNull) {
                guard let rows = value as? [String], rows.count <= maxRows else { return nil }
                s.rows = rows
            }
            if let value = d["mark"], !(value is NSNull) {
                guard let n = value as? NSNumber, Double(n.intValue) == n.doubleValue, s.rows.indices.contains(n.intValue)
                else { return nil }
                s.mark = n.intValue
            }
            guard !(s.rows.isEmpty && s.caption.isEmpty && s.code.isEmpty) else { return nil }
            steps.append(s)
        }
        return steps
    }

    // The step showing `elapsed` seconds after the loop began.
    static func index(at elapsed: Double, count: Int) -> Int {
        count > 0 ? Int(max(0, elapsed) / seconds) % count : 0
    }

    // The first row drawn, so that the marked one is on screen.
    static func firstRow(_ s: GuideStep) -> Int {
        max(0, min((s.mark ?? 0) - (shownRows(s) - 3), s.rows.count - shownRows(s)))
    }
}

protocol GuidePlayer: AnyObject {
    var supported: Bool { get }
    var active: Bool { get }
    func start(_ steps: [GuideStep], done: @escaping (Bool) -> Void) // false: it couldn't start
    func update(_ steps: [GuideStep])
    func stop()
}

enum GuideCalls {
    static func handle(_ method: String, _ params: [String: Any], _ player: GuidePlayer,
                       reply: @escaping (Any?, String?) -> Void) {
        func state(_ supported: Bool) { reply(["supported": supported, "active": player.active], nil) }
        switch method {
        case "guide.start", "guide.update":
            guard let steps = GuideSteps.parse(params["steps"]) else { return reply(nil, "bad_params: steps") }
            if method == "guide.update" {
                player.update(steps)
                return state(player.supported)
            }
            guard player.supported else { return state(false) }
            player.start(steps) { started in state(started) }
        case "guide.stop":
            player.stop()
            state(player.supported)
        default:
            state(player.supported)
        }
    }
}

#if canImport(AVKit) && canImport(UIKit)
import AVFoundation
import AVKit
import UIKit

// Main thread only.
final class GuidePiP: NSObject, GuidePlayer, AVPictureInPictureControllerDelegate,
                      AVPictureInPictureSampleBufferPlaybackDelegate {
    static let shared = GuidePiP()

    static func register(_ b: Bridge) {
        func handle(_ method: String, _ c: Bridge.Call) {
            DispatchQueue.main.async { GuideCalls.handle(method, c.params, shared, reply: c.reply) }
        }
        // The names spelled out: test_bridge_contract.py reads them.
        b.on("guide.start") { c in
            DispatchQueue.main.async { shared.tag = c.params["tag"] as? String } // before the start, on the same queue
            handle("guide.start", c)
        }
        b.on("guide.update") { c in handle("guide.update", c) }
        b.on("guide.stop") { c in handle("guide.stop", c) }
        b.on("guide.status") { c in handle("guide.status", c) }
    }

    // F631: what a This iPhone pairing does to the window it opened (guide.start {tag: "pairing"}), and to no other:
    // the code once Pair is tapped, closed once the pairing is over. Called by IDeviceBridge, from any queue.
    static func pairingCode(_ code: String) {
        DispatchQueue.main.async {
            guard shared.tag == "pairing" else { return }
            shared.update([GuideStep(header: "Pairing Code", caption: "Type this code", code: "\(code.prefix(3)) \(code.suffix(3))")])
        }
    }

    static func pairingEnded() {
        DispatchQueue.main.async { if shared.tag == "pairing" { shared.stop() } }
    }

    private var tag: String? // whose window it is: guide.start's `tag`
    private var steps: [GuideStep] = []
    private var since = Date()
    private var controller: AVPictureInPictureController?
    private var host: UIView?
    private let layer = AVSampleBufferDisplayLayer()
    private var timer: Timer?
    private var waiting: [(Bool) -> Void] = [] // start replies, until iOS says it started or didn't
    private var run = 0 // which start a delayed block belongs to
    private var stopping = false
    private var foreground: NSObjectProtocol?

    var supported: Bool { AVPictureInPictureController.isPictureInPictureSupported() }
    var active: Bool { !stopping && controller?.isPictureInPictureActive == true }
    var holdsAudio: Bool { controller != nil } // the window needs the audio session until it's gone

    func start(_ steps: [GuideStep], done: @escaping (Bool) -> Void) {
        if stopping { tearDown() }
        if controller != nil {
            update(steps)
            if active { done(true) } else { waiting.append(done) }
            return
        }
        guard UIApplication.shared.applicationState == .active,
              let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                  .flatMap({ $0.windows }).first(where: { $0.isKeyWindow }) else { return done(false) }
        // Playback, mixed with others: PiP needs a playback session, and the person's music keeps playing.
        let session = AVAudioSession.sharedInstance()
        // While KeepAlive holds it (a pairing, an install) it is that already, and is left as it is: changing it under
        // its playing loop paused the music (F631a).
        do {
            if KeepAlive.shared.holds == 0 {
                try session.setCategory(.playback, mode: .moviePlayback, options: [.mixWithOthers])
                try session.setActive(true)
            }
        } catch {
            DeviceLog.say("\(Brand.name) guide: no audio session: \(error.localizedDescription)")
            return done(false)
        }
        run += 1
        let this = run
        waiting = [done]
        // The layer iOS takes the window from has to be in the window: behind the page, where nobody sees it.
        let view = UIView(frame: CGRect(x: window.bounds.width - 136, y: window.safeAreaInsets.top, width: 120, height: 160))
        view.isUserInteractionEnabled = false
        layer.flushAndRemoveImage()
        layer.frame = view.bounds
        layer.videoGravity = .resizeAspect
        view.layer.addSublayer(layer)
        window.insertSubview(view, at: 0)
        host = view
        let c = AVPictureInPictureController(contentSource: .init(sampleBufferDisplayLayer: layer, playbackDelegate: self))
        c.delegate = self
        c.requiresLinearPlayback = true // skipping off; iOS 27 still draws the two skip buttons, dead (B786)
        // AVKit's own style switch, not public: 1 leaves only close and back-to-app, so no skip or pause buttons.
        if c.responds(to: NSSelectorFromString("setControlsStyle:")) { c.setValue(1, forKey: "controlsStyle") }
        controller = c
        self.steps = steps
        since = Date()
        draw()
        // Frames again and again: the next step when it's due, and a layer iOS flushed in the background fills again.
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in self?.draw() }
        RunLoop.main.add(t, forMode: .common)
        timer = t
        foreground = NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification,
                                                            object: nil, queue: .main) { [weak self] _ in self?.stop() }
        begin(this, tries: 30)
    }

    // isPictureInPicturePossible turns true a moment after the controller is made.
    private func begin(_ this: Int, tries: Int) {
        guard this == run, let c = controller else { return }
        if c.isPictureInPicturePossible {
            c.startPictureInPicture()
            // iOS has ignored a first start without a word (iOS 27): ask once more before giving up.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
                guard let self = self, this == self.run, !self.waiting.isEmpty, !c.isPictureInPictureActive else { return }
                c.startPictureInPicture()
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
                guard let self = self, this == self.run, !self.waiting.isEmpty else { return }
                self.fail("iOS didn't say it started")
            }
        } else if tries > 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.begin(this, tries: tries - 1) }
        } else {
            fail("not possible here")
        }
    }

    private func fail(_ why: String) {
        DeviceLog.say("\(Brand.name) guide: didn't start: \(why)")
        controller?.stopPictureInPicture() // one that starts late has no one waiting for it
        tearDown()
    }

    func update(_ steps: [GuideStep]) {
        guard controller != nil, !stopping else { return }
        self.steps = steps
        since = Date()
        draw()
    }

    func stop() {
        guard let c = controller, c.isPictureInPictureActive else { return tearDown() }
        stopping = true
        timer?.invalidate()
        let this = run
        c.stopPictureInPicture()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            if this == self?.run && self?.stopping == true { self?.tearDown() } // didStop never came
        }
    }

    private func tearDown() {
        guard controller != nil else { return }
        run += 1
        stopping = false
        timer?.invalidate()
        timer = nil
        controller = nil
        layer.removeFromSuperlayer()
        host?.removeFromSuperview()
        host = nil
        if let f = foreground { NotificationCenter.default.removeObserver(f) }
        foreground = nil
        // An install's silent loop (KeepAlive, Sideload.swift) shares the session: leave it on for that.
        if KeepAlive.shared.holds == 0 {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        finish(false)
    }

    private func finish(_ started: Bool) {
        let replies = waiting
        waiting = []
        replies.forEach { $0(started) }
    }

    func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) {
        guard c === controller else { return c.stopPictureInPicture() }
        finish(true)
    }

    func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
        if c === controller { fail(error.localizedDescription) }
    }

    // Its close button, or the end stop() asked for.
    func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) {
        if c === controller { tearDown() }
    }

    func pictureInPictureController(_ c: AVPictureInPictureController,
                                    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
        done(true)
    }

    // A live stream with nothing to pause or seek.
    func pictureInPictureController(_ c: AVPictureInPictureController, setPlaying playing: Bool) {}
    func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange {
        CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
    }
    func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { false }
    func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize size: CMVideoDimensions) {}
    func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval interval: CMTime,
                                    completion done: @escaping () -> Void) { done() }

    private func draw() {
        guard !steps.isEmpty else { return }
        if layer.status == .failed { layer.flush() }
        let step = steps[GuideSteps.index(at: Date().timeIntervalSince(since), count: steps.count)]
        if let frame = GuideFrame.sample(step, dark: UIScreen.main.traitCollection.userInterfaceStyle == .dark) {
            layer.enqueue(frame)
        }
    }
}

// One frame: a Settings-like page drawn in our own shapes (no Apple icons), 600x800, with the caption along the foot.
// CoreGraphics on the CPU, so it draws in the background too.
enum GuideFrame {
    static let width = 600, height = 800

    static func sample(_ step: GuideStep, dark: Bool) -> CMSampleBuffer? {
        var buffer: CVPixelBuffer?
        let attrs = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
        CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_32BGRA, attrs, &buffer)
        guard let pixels = buffer else { return nil }
        CVPixelBufferLockBaseAddress(pixels, [])
        let info = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        if let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pixels), width: width, height: height, bitsPerComponent: 8,
                               bytesPerRow: CVPixelBufferGetBytesPerRow(pixels), space: CGColorSpaceCreateDeviceRGB(),
                               bitmapInfo: info) {
            ctx.translateBy(x: 0, y: CGFloat(height))
            ctx.scaleBy(x: 1, y: -1)
            UIGraphicsPushContext(ctx)
            page(step, dark: dark, ctx)
            UIGraphicsPopContext()
        }
        CVPixelBufferUnlockBaseAddress(pixels, [])
        var format: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: pixels, formatDescriptionOut: &format)
        guard let f = format else { return nil }
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()),
                                        decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: pixels, formatDescription: f,
                                                 sampleTiming: &timing, sampleBufferOut: &sample)
        guard let s = sample else { return nil }
        if let list = CMSampleBufferGetSampleAttachmentsArray(s, createIfNecessary: true), CFArrayGetCount(list) > 0 {
            let d = unsafeBitCast(CFArrayGetValueAtIndex(list, 0), to: CFMutableDictionary.self)
            CFDictionarySetValue(d, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
                                 Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
        }
        return s
    }

    private static func gray(_ white: CGFloat) -> UIColor { UIColor(white: white, alpha: 1) }

    private static func box(_ r: CGRect, _ radius: CGFloat, _ color: UIColor) {
        color.setFill()
        UIBezierPath(roundedRect: r, cornerRadius: radius).fill()
    }

    // One line of text in `r`, centred vertically, smaller if it wouldn't fit.
    private static func text(_ s: String, in r: CGRect, size: CGFloat, weight: UIFont.Weight, color: UIColor,
                             centred: Bool = false, mono: Bool = false) {
        var size = size
        func font() -> UIFont {
            mono ? .monospacedDigitSystemFont(ofSize: size, weight: weight) : .systemFont(ofSize: size, weight: weight)
        }
        while size > 18 && (s as NSString).size(withAttributes: [.font: font()]).width > r.width { size -= 2 }
        let style = NSMutableParagraphStyle()
        style.alignment = centred ? .center : .natural
        style.lineBreakMode = .byTruncatingTail
        let line = font().lineHeight
        (s as NSString).draw(in: CGRect(x: r.minX, y: r.midY - line / 2, width: r.width, height: line),
                             withAttributes: [.font: font(), .foregroundColor: color, .paragraphStyle: style])
    }

    private static func page(_ step: GuideStep, dark: Bool, _ ctx: CGContext) {
        let w = CGFloat(width), h = CGFloat(height)
        let ground = dark ? gray(0) : UIColor(red: 0.95, green: 0.95, blue: 0.97, alpha: 1)
        let ink = dark ? gray(1) : gray(0)
        let card = dark ? gray(0.11) : gray(1)
        let faint = dark ? gray(0.2) : gray(0.87)
        box(CGRect(x: 0, y: 0, width: w, height: h), 0, ground)
        text(step.header, in: CGRect(x: 44, y: 28, width: w - 88, height: 50), size: 28, weight: .semibold,
             color: gray(dark ? 0.6 : 0.45))
        var top: CGFloat = 92
        if !step.code.isEmpty {
            // With no rows the code is all there is to read: bigger, in the middle.
            let alone = step.rows.isEmpty
            let height: CGFloat = alone ? 260 : 140
            if alone { top = 250 }
            box(CGRect(x: 24, y: top, width: w - 48, height: height), 28, card)
            text(step.code, in: CGRect(x: 44, y: top, width: w - 88, height: height), size: alone ? 140 : 92, weight: .bold,
                 color: ink, centred: true, mono: true)
            top += height + 20
        }
        let first = GuideSteps.firstRow(step)
        let shown = Array(step.rows.indices.dropFirst(first).prefix(GuideSteps.shownRows(step)))
        let row: CGFloat = 92
        if !shown.isEmpty {
            box(CGRect(x: 24, y: top, width: w - 48, height: row * CGFloat(shown.count)), 28, card)
        }
        for (n, i) in shown.enumerated() {
            let y = top + row * CGFloat(n)
            if n > 0 { box(CGRect(x: 122, y: y, width: w - 146, height: 2), 0, faint) }
            let icon = CGRect(x: 48, y: y + 20, width: 52, height: 52)
            if i == step.mark {
                let accent = UIColor(red: 0.04, green: 0.52, blue: 1, alpha: 1)
                box(icon, 12, accent)
                text(step.rows[i], in: CGRect(x: 122, y: y, width: w - 170, height: row), size: 36, weight: .regular,
                     color: ink)
                let ring = UIBezierPath(roundedRect: CGRect(x: 28, y: y + 4, width: w - 56, height: row - 8), cornerRadius: 22)
                ring.lineWidth = 6
                accent.setStroke()
                ring.stroke()
            } else {
                box(icon, 12, faint)
                box(CGRect(x: 122, y: y + 37, width: 190, height: 18), 9, faint)
            }
        }
        guard !step.caption.isEmpty else { return }
        // The page fades out under the caption.
        let colors = [ground.withAlphaComponent(0).cgColor, ground.cgColor] as CFArray
        if let fade = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1]) {
            ctx.saveGState()
            ctx.clip(to: CGRect(x: 0, y: h - 210, width: w, height: 210))
            ctx.drawLinearGradient(fade, start: CGPoint(x: 0, y: h - 210), end: CGPoint(x: 0, y: h - 110),
                                   options: [.drawsAfterEndLocation])
            ctx.restoreGState()
        }
        text(step.caption, in: CGRect(x: 24, y: h - 120, width: w - 48, height: 90), size: 58, weight: .bold, color: ink,
             centred: true)
    }
}
#endif
