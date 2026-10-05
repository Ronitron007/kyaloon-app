import Foundation

/// Page text rules of observation format v1 (node 06 `sanitizePageText` and `quote`).
public enum PageString {
  /// The cap of a label, such as the page title, in UTF-16 code units (`LABEL_UNITS`).
  public static let labelUnits = 120

  /// Replaces page `<` with U+2039 and page `{` with U+FF5B.
  public static func sanitize(_ raw: String) -> String {
    raw.replacingOccurrences(of: "<", with: "\u{2039}").replacingOccurrences(of: "{", with: "\u{FF5B}")
  }

  /// Keeps at most `units` UTF-16 code units. It never cuts a surrogate pair.
  public static func cap(_ value: String, units: Int) -> String {
    var used = 0
    var out = String.UnicodeScalarView()
    for scalar in value.unicodeScalars {
      let size = scalar.utf16.count
      if used + size > units { break }
      out.append(scalar)
      used += size
    }
    return String(out)
  }

  /// One JSON string literal with the same bytes as JavaScript `JSON.stringify`,
  /// plus `\u` escapes for U+007F to U+009F, U+2028 and U+2029.
  public static func quote(_ value: String) -> String {
    var out = "\""
    for scalar in value.unicodeScalars {
      switch scalar {
      case "\"": out += "\\\""
      case "\\": out += "\\\\"
      case "\n": out += "\\n"
      case "\r": out += "\\r"
      case "\t": out += "\\t"
      case "\u{08}": out += "\\b"
      case "\u{0C}": out += "\\f"
      default:
        let v = scalar.value
        if v < 0x20 || (v >= 0x7F && v <= 0x9F) || v == 0x2028 || v == 0x2029 {
          out += String(format: "\\u%04x", v)
        } else {
          out.unicodeScalars.append(scalar)
        }
      }
    }
    return out + "\""
  }

  /// A page string for the observation: sanitize, cap, quote.
  public static func render(_ raw: String, units: Int = labelUnits) -> String {
    quote(cap(sanitize(raw), units: units))
  }
}
