import Foundation

let checker = Checker()
deadlineChecks(checker)
contractChecks(checker)
mirrorFixtureChecks(checker)
pageStringChecks(checker)
observationChecks(checker)
policyChecks(checker)
stepRunnerChecks(checker)
bridgeChecks(checker)
goldenChecks(checker, write: CommandLine.arguments.contains("--write-golden"))
print("\(checker.passes) passed, \(checker.failures) failed")
exit(checker.failures == 0 ? 0 : 1)
