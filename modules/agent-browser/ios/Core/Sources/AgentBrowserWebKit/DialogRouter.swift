#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#if canImport(AgentBrowserLogic)
import AgentBrowserLogic
#endif

final class DialogRouter: DialogPort {
  var present: ((UIAlertController) -> Bool)?

  private let mode: ModeState
  private let book: DialogBook<ObjectIdentifier>
  private var active: ObjectIdentifier?
  private var alerts: [Int: UIAlertController] = [:]

  private let lock = NSLock()
  private var activeHeld: HeldDialog?
  private var watchers: [UUID: () -> Void] = [:]

  init(mode: ModeState, lifetimeMs: Int) {
    self.mode = mode
    book = DialogBook(lifetimeMs: lifetimeMs) { afterMs, fire in
      let timer = DispatchSource.makeTimerSource(queue: .main)
      timer.schedule(deadline: .now() + .milliseconds(afterMs))
      timer.setEventHandler(handler: fire)
      timer.resume()
      return { timer.cancel() }
    }
    book.onEnd = { [weak self] held in self?.ended(held) }
    mode.observe { [weak self] _ in
      let changed: () -> Void = { self?.modeChanged() }
      Thread.isMainThread ? changed() : DispatchQueue.main.async(execute: changed)
    }
  }

  func activeDialog() -> HeldDialog? {
    lock.withLock { activeHeld }
  }

  func answer(_ token: Int, with reply: DialogReply) -> Bool {
    onMain {
      guard let active = self.active else { return false }
      return self.book.end(active, .answered(reply), token: token)
    }
  }

  func endAll() {
    onMain { self.book.endAll(.cleared) }
  }

  func alert(_ message: String, in webView: WKWebView, completion: @escaping () -> Void) {
    open(DialogFacts(kind: .alert, text: message), in: webView, answer: DialogAnswer(kind: .alert) { _ in completion() })
  }

  func confirm(_ message: String, in webView: WKWebView, completion: @escaping (Bool) -> Void) {
    open(DialogFacts(kind: .confirm, text: message), in: webView, answer: DialogAnswer(kind: .confirm) { completion($0.confirmed) })
  }

  func prompt(_ message: String, defaultText: String?, in webView: WKWebView, completion: @escaping (String?) -> Void) {
    open(DialogFacts(kind: .prompt, text: message, defaultText: defaultText), in: webView, answer: DialogAnswer(kind: .prompt) { completion($0.promptText) })
  }

  func activate(_ webView: WKWebView) {
    active = ObjectIdentifier(webView)
    dropBackground()
    publish()
  }

  func holds(_ webView: WKWebView) -> Bool {
    book.dialog(on: ObjectIdentifier(webView)) != nil
  }

  func end(_ webView: WKWebView, _ cause: DialogEnd) {
    book.end(ObjectIdentifier(webView), cause)
  }

  func watch(_ onDialog: @escaping () -> Void) -> UUID {
    let token = UUID()
    let heldNow = lock.withLock { () -> Bool in
      watchers[token] = onDialog
      return activeHeld != nil
    }
    if heldNow { onDialog() }
    return token
  }

  func unwatch(_ token: UUID) {
    lock.withLock { watchers[token] = nil }
  }

  func tapped(_ token: Int, _ reply: DialogReply) {
    book.end(token: token, .answered(reply))
  }

  private func open(_ facts: DialogFacts, in webView: WKWebView, answer: DialogAnswer) {
    let tab = ObjectIdentifier(webView)
    guard DialogRule.holds(mode: mode.mode, activeTab: tab == active) else {
      answer.finish(.background)
      return
    }
    guard book.open(facts, on: tab, answer: answer) != nil else { return }
    publish()
    syncAlerts()
  }

  private func modeChanged() {
    dropBackground()
    syncAlerts()
  }

  private func dropBackground() {
    guard mode.mode == .agent else { return }
    book.endAll(.background, except: active)
  }

  private func ended(_ held: HeldDialog) {
    publish()
    if let alert = alerts.removeValue(forKey: held.token), alert.presentingViewController != nil {
      alert.dismiss(animated: false) { [weak self] in self?.syncAlerts() }
    } else {
      syncAlerts()
    }
  }

  private func publish() {
    let current = active.flatMap(book.dialog(on:))
    let fire = lock.withLock { () -> [() -> Void] in
      let opened = current != nil && current?.token != activeHeld?.token
      activeHeld = current
      return opened ? Array(watchers.values) : []
    }
    fire.forEach { $0() }
  }

  private func syncAlerts() {
    guard mode.mode == .user else {
      alerts.values.forEach { $0.dismiss(animated: false) }
      alerts = [:]
      return
    }
    guard alerts.isEmpty, let next = book.oldest?.dialog else { return }
    let alert = makeAlert(for: next)
    if present?(alert) == true { alerts[next.token] = alert }
  }

  private func makeAlert(for held: HeldDialog) -> UIAlertController {
    let alert = UIAlertController(title: nil, message: held.facts.text, preferredStyle: .alert)
    let token = held.token
    let reply: (DialogReply) -> (UIAlertAction) -> Void = { [weak self] reply in { _ in self?.tapped(token, reply) } }
    switch held.facts.kind {
    case .alert:
      alert.addAction(UIAlertAction(title: "OK", style: .default, handler: reply(.dismiss)))
    case .confirm:
      alert.addAction(UIAlertAction(title: "Cancel", style: .cancel, handler: reply(.confirm(false))))
      alert.addAction(UIAlertAction(title: "OK", style: .default, handler: reply(.confirm(true))))
    case .prompt:
      alert.addTextField { $0.text = held.facts.defaultText }
      alert.addAction(UIAlertAction(title: "Cancel", style: .cancel, handler: reply(.prompt(nil))))
      alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self, weak alert] _ in
        self?.tapped(token, .prompt(alert?.textFields?.first?.text ?? ""))
      })
    }
    return alert
  }

  private func onMain<T>(_ body: @escaping () -> T) -> T {
    Thread.isMainThread ? body() : DispatchQueue.main.sync(execute: body)
  }
}
#endif
