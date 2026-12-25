// TouchTargets: fail a UI test when a screen's touch targets are too small or
// too close together, so a thumb aimed at one never lands on another.
//
//     import TouchTargets
//
//     app.buttons["Write to Paul"].tap()
//     assertTouchTargets(app, screen: "person")          // in any XCTestCase
//
// Two rules, measured on the screen as it is drawn:
//
//   1. SIZE. Every target is at least `minSize` (44 pt, Apple's minimum hit
//      area) in both directions. The only control in a list row is measured
//      as the row, because the row is what takes the tap; a row holding
//      several controls has each measured as itself. A row with no control in
//      it is text, not a target. Controls Apple draws itself
//      -- navigation bar, tab bar, toolbar, keyboard, segmented control,
//      alerts, a map's own Legal link and compass, a sheet's grabber, and the
//      text and context menus with their page arrows -- are left alone: their hit areas extend past what the
//      accessibility frame reports. So is a text field's size: a field that
//      grows with its text reports the text's height, not the box drawn
//      around it, so make the whole box focus the field instead (a tap
//      gesture on the outline) -- its spacing is still checked. A control
//      that reports one frame twice (a menu and its label) is one target.
//
//   2. GAP. Two targets are at least `minGap` (16 pt) apart, edge to edge,
//      when the distance between them is a layout decision: both fixed on the
//      screen (a key above a tab bar), both in the same scrolling content, or
//      both in the same row of a list (a table or collection view, or a view
//      named in `rules.lists`: a scroll view of rows, or segments drawn
//      without a segmented control). Rows of a list abut by design, and the
//      swipe buttons iOS slides out beside a row are iOS's, so targets in two
//      different rows, or outside any row, of one list are not compared. A row
//      scrolled half under a bar is not a layout decision either, so a target
//      in scrolling content is never compared with one outside it. Pairs
//      inside one of Apple's own containers are exempt, as for size, and so is
//      everything on the keyboard. Overlapping targets fail at any size; one
//      target inside another (a button in its own row, a button drawn inside
//      a text field's box as iOS draws a clear button) is not a pair.
//
//   3. VISIBLE. Every target shows something: at least `minMarked` (1.5%)
//      of the pixels in the middle half of its frame, where its glyph or
//      label sits, are a tenth brighter or darker than that area's commonest
//      shade. The edges are left out because a field's outline or a bar's
//      rule running through them is not the target. A button that reports
//      itself to accessibility but draws nothing -- white on white, a fill
//      that never sized itself, a view faded to nothing -- passes `exists`
//      and `isHittable` and fails here. So does a control left under an
//      opaque overlay (a drawer slid over a tab bar): VoiceOver still finds
//      it, so hide what the overlay covers (`.accessibilityHidden`).
//
// Before reporting, each offending target is asked whether it can be hit at
// all, so a row hidden under an opaque bar is not reported against the bar.

import XCTest

public struct TouchTargetRules: Sendable {
    /// The smallest a target may be in either direction, in points.
    public var minSize: CGFloat
    /// The smallest edge-to-edge distance between two targets, in points.
    public var minGap: CGFloat
    /// Accessibility identifiers of views whose children abut by design: a scroll view whose rows are a list drawn
    /// without a table or collection view, or a row of segments drawn without a segmented control.
    public var lists: Set<String>
    /// The least share of a target's pixels that must stand out from its commonest shade.
    public var minMarked: Double

    public init(minSize: CGFloat = 44, minGap: CGFloat = 16, lists: Set<String> = [], minMarked: Double = 0.015) {
        self.minSize = minSize
        self.minGap = minGap
        self.lists = lists
        self.minMarked = minMarked
    }
}

public struct TouchTargetProblem: CustomStringConvertible, Sendable {
    public let description: String
}

public enum TouchTargets {
    /// Every problem on the screen as it is now, worst first.
    public static func problems(in app: XCUIApplication, rules: TouchTargetRules = .init()) throws -> [TouchTargetProblem] {
        let root = try app.snapshot()
        var targets: [Target] = []
        var counts: [XCUIElement.ElementType: Int] = [:]
        var rows: [Int: CGRect] = [:]
        collect(root, path: [], screen: root.frame, lists: rules.lists, into: &targets, counts: &counts, rows: &rows)
        // The keyboard is Apple's, and its keys are not all inside the
        // keyboard element: the dictation and globe keys sit under it, and on
        // iPad the Undo / Redo / Paste bar sits above it, in the keyboard's
        // own window.
        if let keyboardTop = keyboardTop(root) {
            targets.removeAll { $0.frame.maxY > keyboardTop }
        }
        let keyboardWindows = Set(root.children.enumerated().compactMap { index, window in
            keyboardTop(window) == nil ? nil : index
        })
        targets.removeAll { $0.window.map(keyboardWindows.contains) ?? false }
        let perRow = Dictionary(grouping: targets.compactMap(\.row), by: { $0 }).mapValues(\.count)
        // Rounding in layout reports a 44 pt row as 43.99.
        let tolerance: CGFloat = 0.5

        var problems: [(severity: CGFloat, problem: TouchTargetProblem, targets: [Target])] = []

        var measured = Set<String>()
        for target in targets where target.systems.isEmpty && !textTypes.contains(target.type) {
            guard measured.insert("\(target.frame)").inserted else { continue }
            let alone = target.row.map { perRow[$0] == 1 } ?? false
            let area = alone ? (target.row.flatMap { rows[$0] } ?? target.frame) : target.frame
            let short = min(area.width, area.height)
            if short < rules.minSize - tolerance {
                problems.append((rules.minSize - short, TouchTargetProblem(description:
                    "\(target.name) is \(points(area.width))×\(points(area.height)) pt; the minimum is \(points(rules.minSize)) pt"
                ), [target]))
            }
        }

        for i in targets.indices {
            for j in targets.indices where j > i {
                let a = targets[i], b = targets[j]
                guard a.comparable(with: b), !inField(a, b), !inField(b, a) else { continue }
                let gap = distance(a.frame, b.frame)
                if gap < rules.minGap - tolerance {
                    let what = gap < 0
                        ? "overlap"
                        : "are \(points(gap)) pt apart; the minimum is \(points(rules.minGap)) pt"
                    problems.append((rules.minGap - gap, TouchTargetProblem(description:
                        "\(a.name) and \(b.name) \(what)"
                    ), [a, b]))
                }
            }
        }

        let picture = Picture(app.screenshot().image, of: root.frame)
        for target in targets where target.systems.isEmpty && !textTypes.contains(target.type) {
            // The middle, a quarter of the shorter side in from every edge, so a
            // box's border stays out; read in squares, so a wide row with a short
            // left-aligned word counts that word rather than the empty rest.
            let margin = min(target.frame.width, target.frame.height) / 4
            let middle = target.frame.insetBy(dx: margin, dy: margin)
            guard target.shownIn?.contains(middle) ?? true else { continue }
            let side = min(middle.width, middle.height)
            guard side > 0, let picture else { continue }
            let squares = stride(from: middle.minX, to: middle.maxX, by: side).map {
                CGRect(x: $0, y: middle.minY, width: min(side, middle.maxX - $0), height: middle.height)
            }
            guard let marked = squares.compactMap({ picture.marked($0) }).max(),
                  marked < rules.minMarked else { continue }
            problems.append((rules.minSize, TouchTargetProblem(description:
                "\(target.name) shows nothing: \(String(format: "%.1f", marked * 100))% of the middle of its \(points(target.frame.width))×\(points(target.frame.height)) pt stands out from its background"
            ), [target]))
        }

        // A target that cannot be hit -- under an opaque bar, behind a sheet --
        // is nobody's problem.
        var hittable: [Int: Bool] = [:]
        func canHit(_ target: Target) -> Bool {
            if let known = hittable[target.serial] { return known }
            // The same element, read again: found by its frame, which can
            // differ from the snapshot's by a fraction of a point, because its
            // place among its type shifts as the screen changes. Then it is
            // looked for among those with its label: each frame asked for reads
            // the whole screen again, which on a long list takes most of a
            // second. Not found, it counts as hittable.
            let sameType = app.descendants(matching: target.type), element = sameType.element(boundBy: target.indexAmongType)
            let same = element.exists && element.frame.isClose(to: target.frame) ? element
                : sameType.matching(NSPredicate(format: "label == %@", target.label)).allElementsBoundByIndex
                    .first { $0.frame.isClose(to: target.frame) }
            let answer = same?.isHittable ?? true
            hittable[target.serial] = answer
            return answer
        }

        return problems
            .filter { $0.targets.allSatisfy(canHit) }
            .sorted { $0.severity > $1.severity }
            .map(\.problem)
    }

    /// A button drawn inside a text field's box is the field's own, as iOS
    /// draws a field's clear button there; the two are not a pair.
    private static func inField(_ button: Target, _ field: Target) -> Bool {
        textTypes.contains(field.type) && !textTypes.contains(button.type)
            && field.frame.insetBy(dx: -0.5, dy: -0.5).contains(button.frame)
    }

    // MARK: - Reading the screen

    private static let targetTypes: Set<XCUIElement.ElementType> = [
        .button, .link, .switch, .toggle, .slider, .stepper,
        .textField, .secureTextField, .searchField, .textView,
        .menuButton, .popUpButton, .disclosureTriangle, .incrementArrow,
    ]

    private static let textTypes: Set<XCUIElement.ElementType> = [
        .textField, .secureTextField, .searchField, .textView,
    ]

    /// Apple's own containers: their layout is the system's, not the app's.
    private static let systemTypes: Set<XCUIElement.ElementType> = [
        .navigationBar, .tabBar, .toolbar, .keyboard, .segmentedControl,
        .alert, .sheet, .picker, .datePicker, .menu, .menuBar, .statusBar, .map,
    ]

    private static let scrollTypes: Set<XCUIElement.ElementType> = [
        .table, .collectionView, .scrollView, .webView,
    ]

    private struct Ancestor {
        let type: XCUIElement.ElementType
        let serial: Int
        let frame: CGRect
    }

    private struct Target {
        let serial: Int
        let type: XCUIElement.ElementType
        let indexAmongType: Int
        let frame: CGRect
        let label: String
        let name: String
        /// Every one of Apple's own containers this sits in; MapKit nests
        /// its annotations in two.
        let systems: Set<Int>
        /// The nearest scrolling container, if any.
        let scroll: Int?
        /// The part of the screen its scrolling containers leave it, if any: scrolled past their edge, it is
        /// not drawn, though iOS still calls it hittable.
        let shownIn: CGRect?
        /// Whether that container is a list (table or collection view).
        let inList: Bool
        /// The list row this sits in, if any.
        let row: Int?
        /// Which of the application's windows this is in.
        let window: Int?
        let ancestors: Set<Int>

        func comparable(with other: Target) -> Bool {
            if ancestors.contains(other.serial) || other.ancestors.contains(serial) { return false }
            if !systems.isDisjoint(with: other.systems) { return false }
            guard scroll == other.scroll else { return false }
            if inList { return row != nil && row == other.row }
            return true
        }
    }

    private nonisolated(unsafe) static var serial = 0

    private static func collect(
        _ node: XCUIElementSnapshot, path: [Ancestor], screen: CGRect, lists: Set<String>, windowIndex: Int? = nil,
        into targets: inout [Target], counts: inout [XCUIElement.ElementType: Int],
        rows: inout [Int: CGRect]
    ) {
        serial += 1
        let mine = serial
        let type = node.elementType
        if type == .cell { rows[mine] = node.frame }
        var index = 0
        if targetTypes.contains(type) {
            index = counts[type, default: 0]
            counts[type] = index + 1
            let frame = node.frame
            if !frame.isEmpty, frame.intersects(screen), !isSheetGrabber(node) {
                targets.append(Target(
                    serial: mine,
                    type: type,
                    indexAmongType: index,
                    frame: frame,
                    label: node.label,
                    name: describe(node),
                    systems: Set(path.filter { systemTypes.contains($0.type) }.map(\.serial)),
                    scroll: path.last { scrollTypes.contains($0.type) }?.serial,
                    shownIn: path.filter { scrollTypes.contains($0.type) }.map(\.frame).reduce(nil) { $0?.intersection($1) ?? $1 },
                    inList: path.last { scrollTypes.contains($0.type) }.map { [.table, .collectionView].contains($0.type) } ?? false,
                    row: path.last { $0.type == .cell }?.serial,
                    window: windowIndex,
                    ancestors: Set(path.map(\.serial))
                ))
            }
        }
        // iOS presents its text and context menus in a window of their own,
        // reporting the items as menu items with no menu around them. MapKit
        // puts its Legal link beside the map, in a view no larger than the map.
        let kind: XCUIElement.ElementType = type == .window && holdsMenuItem(node) ? .menu
            : wrapsMap(node) ? .map
            : lists.contains(node.identifier) ? .collectionView : type
        let below = path + [Ancestor(type: kind, serial: mine, frame: node.frame)]
        for (index, child) in node.children.enumerated() {
            collect(child, path: below, screen: screen, lists: lists, windowIndex: windowIndex ?? (path.isEmpty ? index : nil),
                    into: &targets, counts: &counts, rows: &rows)
        }
    }

    /// The grabber iOS draws atop a sheet that shows its drag indicator. It
    /// has no element type of its own, so it is known by the name iOS gives it.
    private static func isSheetGrabber(_ node: XCUIElementSnapshot) -> Bool {
        node.elementType == .button && node.identifier.isEmpty && node.label == "Sheet Grabber"
    }

    private static func wrapsMap(_ node: XCUIElementSnapshot) -> Bool {
        node.children.contains { $0.frame.insetBy(dx: -0.5, dy: -0.5).contains(node.frame) && ($0.elementType == .map || wrapsMap($0)) }
    }

    private static func holdsMenuItem(_ node: XCUIElementSnapshot) -> Bool {
        node.elementType == .menuItem || node.children.contains(where: holdsMenuItem)
    }

    private static func keyboardTop(_ node: XCUIElementSnapshot) -> CGFloat? {
        if node.elementType == .keyboard, !node.frame.isEmpty { return node.frame.minY }
        for child in node.children {
            if let top = keyboardTop(child) { return top }
        }
        return nil
    }

    private static func describe(_ node: XCUIElementSnapshot) -> String {
        let words = [node.label, node.identifier, (node.value as? String) ?? ""]
            .first { !$0.isEmpty } ?? "unlabelled"
        return "\"\(words.prefix(40))\" (\(kind(node.elementType)))"
    }

    private static func kind(_ type: XCUIElement.ElementType) -> String {
        switch type {
        case .button: return "button"
        case .link: return "link"
        case .switch, .toggle: return "switch"
        case .textField, .secureTextField, .searchField, .textView: return "text field"
        default: return "control"
        }
    }

    /// Edge to edge; negative when the two overlap.
    private static func distance(_ a: CGRect, _ b: CGRect) -> CGFloat {
        if a.intersects(b) {
            let overlap = a.intersection(b)
            return -min(overlap.width, overlap.height)
        }
        let dx = max(0, max(b.minX - a.maxX, a.minX - b.maxX))
        let dy = max(0, max(b.minY - a.maxY, a.minY - b.maxY))
        return (dx * dx + dy * dy).squareRoot()
    }

    private static func points(_ value: CGFloat) -> String {
        value.rounded() == value ? String(Int(value)) : String(format: "%.1f", value)
    }
}

extension XCTestCase {
    /// Fail with every touch-target problem on the screen, by name.
    public func assertTouchTargets(
        _ app: XCUIApplication,
        screen: String,
        rules: TouchTargetRules = .init(),
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let problems = try TouchTargets.problems(in: app, rules: rules)
            guard !problems.isEmpty else { return }
            XCTFail(
                "\(screen): \(problems.count) touch-target problem\(problems.count == 1 ? "" : "s")\n"
                    + problems.map { "  - \($0)" }.joined(separator: "\n"),
                file: file, line: line
            )
        } catch {
            XCTFail("\(screen): could not read the screen: \(error)", file: file, line: line)
        }
    }
}

/// The screen as drawn, to ask whether anything is drawn where a target is.
private struct Picture {
    let width: Int
    let height: Int
    let scale: CGFloat
    let origin: CGPoint
    let luminance: [Float]

    init?(_ image: UIImage, of screen: CGRect) {
        guard let cg = image.cgImage, screen.width > 0 else { return nil }
        let width = cg.width, height = cg.height
        var rgba = [UInt8](repeating: 0, count: width * height * 4)
        let drawn = rgba.withUnsafeMutableBytes { bytes -> Bool in
            guard let context = CGContext(data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                          bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.draw(cg, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard drawn else { return nil }
        self.width = width
        self.height = height
        scale = CGFloat(width) / screen.width
        origin = screen.origin
        luminance = (0..<(width * height)).map { i in
            (0.2126 * Float(rgba[i * 4]) + 0.7152 * Float(rgba[i * 4 + 1]) + 0.0722 * Float(rgba[i * 4 + 2])) / 255
        }
        // XCUITest photographs iPhone Duo's inner display as solid black: a
        // picture of one shade shows nothing about any target, so it is not read.
        guard let first = luminance.first, luminance.contains(where: { $0 != first }) else { return nil }
    }

    /// The share of the pixels in `frame` at least a tenth brighter or darker
    /// than its commonest shade: about 0 for an empty box, several percent
    /// for a glyph or a word.
    /// Nil for a frame the screen cuts off: the part on screen may be only
    /// its blank margin, as for a list row half under the bottom edge.
    func marked(_ frame: CGRect) -> Double? {
        let px = { (value: CGFloat, start: CGFloat) in Int(((value - start) * self.scale).rounded()) }
        let left = px(frame.minX, origin.x), right = px(frame.maxX, origin.x)
        let top = px(frame.minY, origin.y), bottom = px(frame.maxY, origin.y)
        guard left >= -1, top >= -1, right <= width + 1, bottom <= height + 1 else { return nil }
        let x0 = max(0, left), x1 = min(width, right), y0 = max(0, top), y1 = min(height, bottom)
        guard x1 > x0, y1 > y0 else { return nil }
        var bins = [Int](repeating: 0, count: 64)
        for y in y0..<y1 { for x in x0..<x1 { bins[min(63, Int(luminance[y * width + x] * 64))] += 1 } }
        let commonest = bins.indices.max { bins[$0] < bins[$1] } ?? 0
        let background = (Float(commonest) + 0.5) / 64
        var differing = 0
        for y in y0..<y1 { for x in x0..<x1 where abs(luminance[y * width + x] - background) >= 0.1 { differing += 1 } }
        return Double(differing) / Double((x1 - x0) * (y1 - y0))
    }
}

private extension CGRect {
    /// Within half a point on every edge.
    func isClose(to other: CGRect) -> Bool {
        abs(minX - other.minX) < 0.5 && abs(minY - other.minY) < 0.5
            && abs(maxX - other.maxX) < 0.5 && abs(maxY - other.maxY) < 0.5
    }
}
