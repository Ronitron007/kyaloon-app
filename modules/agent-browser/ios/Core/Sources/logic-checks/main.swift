import Foundation

// Run: `swift run logic-checks` in modules/agent-browser/ios/Core.
// Add `--write-golden` to write the golden replies in modules/agent-browser/golden/ again.
let checker = Checker()
deadlineChecks(checker)
contractChecks(checker)
mirrorFixtureChecks(checker)
pageStringChecks(checker)
observationChecks(checker)
policyChecks(checker)
stepRunnerChecks(checker)
print("\(checker.passes) passed, \(checker.failures) failed")
exit(checker.failures == 0 ? 0 : 1)
