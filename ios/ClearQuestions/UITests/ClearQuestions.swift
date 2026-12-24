import XCTest

/// Answers the questions left on a test phone's screen ("Maestro" Would Like to Send You
/// Notifications). One outlives the app that asked, even deleted, and takes the next app's taps.
final class ClearQuestions: XCTestCase {
    func testNothingIsLeftOnScreen() {
        // On the lock screen or the home screen a question may not show: it waits for an open app.
        XCUIApplication().launch()
        sleep(1)
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<8 {
            let alert = system.alerts.firstMatch
            guard alert.waitForExistence(timeout: 1) else { return }
            let labels = alert.buttons.allElementsBoundByIndex.map(\.label)
            let harmless = ["Don’t Allow", "Not Now", "Later", "Cancel", "Close", "Dismiss", "OK"]
            guard let answer = harmless.first(where: labels.contains) else {
                return XCTFail("no harmless answer to “\(alert.label)”: \(labels)")
            }
            print("ANSWERED “\(alert.label)” with \(answer)")
            alert.buttons[answer].firstMatch.tap()
            sleep(1)
        }
        XCTFail("a question is still on the screen")
    }
}
