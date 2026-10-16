Pod::Spec.new do |s|
  s.name           = 'AgentBrowser'
  s.version        = '0.1.0'
  s.summary        = 'Kyaloon agent browser (node 12)'
  s.description    = 'The in-app WKWebView browser that the Kyaloon buying agent drives.'
  s.author         = 'Kyaloon'
  s.homepage       = 'https://kyaloon.in'
  s.license        = { type: 'UNLICENSED' }
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WebKit', 'CoreLocation'

  # The adapter files, plus the plain Swift core. The check program and the tests stay out.
  s.source_files = [
    '*.swift',
    'Core/Sources/AgentBrowserLogic/**/*.swift',
    'Core/Sources/AgentBrowserWebKit/**/*.swift',
  ]
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
