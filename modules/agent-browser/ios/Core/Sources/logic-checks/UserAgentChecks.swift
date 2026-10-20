import Foundation
import AgentBrowserLogic

func userAgentChecks(_ c: Checker) {
  c.equal("user agent: the Safari tail of iOS 18.7, then the agent token",
          UserAgent.applicationName(osVersion: OperatingSystemVersion(majorVersion: 18, minorVersion: 7, patchVersion: 0)),
          "Version/18.7 Mobile/15E148 Safari/604.1 Agent/Kyaloon")
  c.equal("user agent: Version carries the major and minor version only, like Safari",
          UserAgent.applicationName(osVersion: OperatingSystemVersion(majorVersion: 26, minorVersion: 0, patchVersion: 1)),
          "Version/26.0 Mobile/15E148 Safari/604.1 Agent/Kyaloon")
  let tail = UserAgent.applicationName(osVersion: ProcessInfo.processInfo.operatingSystemVersion)
  c.check("user agent: the tail keeps the Mobile/15E148 token that WebKit drops when the app sets a name",
          tail.contains(" Mobile/15E148 "), tail)
  c.check("user agent: the agent token is the last token", tail.hasSuffix(" Agent/Kyaloon"), tail)
}
