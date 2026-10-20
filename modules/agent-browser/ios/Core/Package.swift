// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "AgentBrowserCore",
  platforms: [.macOS(.v14), .iOS(.v17)],
  products: [
    .library(name: "AgentBrowserLogic", targets: ["AgentBrowserLogic"]),
    .library(name: "AgentBrowserWebKit", targets: ["AgentBrowserWebKit"]),
  ],
  targets: [
    .target(name: "AgentBrowserLogic"),
    .target(name: "AgentBrowserWebKit", dependencies: ["AgentBrowserLogic"]),
    .executableTarget(name: "logic-checks", dependencies: ["AgentBrowserLogic"]),
    .testTarget(name: "AgentBrowserWebKitTests", dependencies: ["AgentBrowserWebKit", "AgentBrowserLogic"]),
  ],
  swiftLanguageModes: [.v5]
)
