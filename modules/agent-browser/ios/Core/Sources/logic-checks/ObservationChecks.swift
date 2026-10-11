import Foundation
import AgentBrowserLogic

func pageStringChecks(_ c: Checker) {
  c.equal("page string: < and { become lookalikes", PageString.sanitize("a<b{c"), "a\u{2039}b\u{FF5B}c")
  c.equal("page string: quote escapes quote, backslash, newline", PageString.quote("a\"b\\c\nd"), "\"a\\\"b\\\\c\\nd\"")
  c.equal("page string: quote escapes C1 and line separators", PageString.quote("x\u{85}y\u{2028}z"), "\"x\\u0085y\\u2028z\"")
  c.equal("page string: quote keeps a slash", PageString.quote("a/b"), "\"a/b\"")
  c.equal("page string: quote escapes a control byte in lowercase hex", PageString.quote("\u{1F}"), "\"\\u001f\"")
  c.equal("page string: cap keeps 120 units", PageString.cap(String(repeating: "a", count: 130), units: 120).count, 120)
  c.equal("page string: cap never cuts a surrogate pair", PageString.cap("ab😀", units: 3), "ab")
}

func observationChecks(_ c: Checker) {
  let facts = PageFacts(url: URL(string: "https://Blinkit.com/prn/x?q=1#top"), title: "Blinkit <b>", tabIndex: 0, tabCount: 1)
  let snap = ObservationBuilder.snapshot(facts)
  c.equal("observation: the url is host and path only", snap.url, "https://blinkit.com/prn/x")
  c.equal("observation: format 2 text with content unavailable", snap.observation, [
    "<<PAGE>>",
    "[page] host=\"blinkit.com\" path=\"/prn/x\" stage=unknown tab=0 tabs=1 title=\"Blinkit \u{2039}b>\"",
    "[content] unavailable reason=loading",
    "[signals]",
    "<</PAGE>>",
  ].joined(separator: "\n"))
  c.equal("observation: the snapshot says format 2", snap.observationMeta.format, 2)
  c.equal("observation: the fallback matches the content block", snap.observationMeta.fallback, "loading")

  let empty = ObservationBuilder.snapshot(PageFacts(url: URL(string: "https://example.com"), title: ""))
  c.equal("observation: an empty path becomes /", empty.url, "https://example.com/")

  for raw in ["http://example.com/", "https://127.0.0.1/", "https://localhost/", "https://example.com:8443/", "about:blank"] {
    let snap = ObservationBuilder.snapshot(PageFacts(url: URL(string: raw), title: "x"))
    c.equal("observation: \(raw) uses the unavailable sentinel", snap.url, ObservationBuilder.unavailableURL)
  }
  let none = ObservationBuilder.snapshot(PageFacts(url: nil, title: "x"))
  c.check("observation: no page uses host invalid.local", none.observation.contains("host=\"invalid.local\" path=\"/unavailable\""))

  let dead = ObservationBuilder.snapshot(PageFacts(url: URL(string: "https://blinkit.com/prn/x"), title: "Whey", terminated: true))
  c.check("observation: a dead web process shows process_terminated", dead.observation.contains("\n[content] unavailable reason=process_terminated\n"))
  c.equal("observation: the fallback names the dead process", dead.observationMeta.fallback, "process_terminated")
  c.equal("observation: a dead web process keeps the page url", dead.url, "https://blinkit.com/prn/x")

  let withheld = ObservationBuilder.withheld(facts)
  c.equal("observation: user mode sends an empty observation", withheld.observation, "")
  c.equal("observation: user mode marks the page withheld", withheld.withheld, "user_control")
  c.equal("observation: user mode hides the url", withheld.url, ObservationBuilder.unavailableURL)
  c.equal("observation: user mode has no fallback", withheld.observationMeta.fallback, nil)
  c.equal("observation: user mode says format 2", withheld.observationMeta.format, 2)
}
