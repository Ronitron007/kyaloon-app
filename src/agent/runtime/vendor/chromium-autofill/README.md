# Vendored Chromium autofill patterns

`patterns.ts` holds a subset of the field label patterns of Chromium autofill. The page runtime uses them in `src/agent/runtime/reader/fields.ts` to find the class of a form field.

## Source

| Item | Value |
|---|---|
| Repository | https://chromium.googlesource.com/chromium/src |
| File | `components/autofill/core/browser/form_parsing/resources/legacy_regex_patterns.json` |
| Commit | `c20972009a7b00a2cec319599ef4f60f02d85422` (2026-10-11) |
| Date copied | 2026-10-11 |
| License | BSD 3-Clause. `LICENSE` is the Chromium `LICENSE` file, with no change. |

## The subset

The file gives patterns for each field type and each language. `patterns.ts` keeps these types and languages only:

| Type | Languages |
|---|---|
| `ONE_TIME_CODE` | `en` |
| `CREDIT_CARD_NUMBER` | `en` |
| `CREDIT_CARD_VERIFICATION_CODE` | `en` |
| `ZIP_CODE` | `en`, `hi` |
| `PHONE` | `en`, `hi` |
| `EMAIL_ADDRESS` | `en`, `hi` |
| `ADDRESS_LINE_1` | `en` (2 patterns) |
| `IN_STREET_LOCATION` | `en` |
| `IN_DEPENDENT_LOCALITY` | `en` |
| `LANDMARK` | `en` |
| `CITY` | `en`, `hi` |
| `STATE` | `en`, `hi` |
| `FULL_NAME` | `en` |
| `FIRST_NAME` | `en`, `hi` |
| `LAST_NAME` | `en`, `hi` |
| `MERCHANT_PROMO_CODE` | `en` |
| `SEARCH_TERM` | `en` |

## Changes

- The JSON file is now a TypeScript object. Each type keeps its list of `positive_pattern` strings, `en` first, then `hi`.
- Each string is the same as in the JSON file. The TypeScript string literals escape each backslash, so the string values do not change.
- The other fields of each entry are not copied: `negative_pattern`, `positive_score`, `match_field_attributes` and `form_control_types`.
- Line 1 is a new `/*!` comment with the Chromium copyright line and "Modified by Kyaloon". esbuild writes `/*!` comments to `runtime.js.LEGAL.txt`.

## How the runtime uses the patterns

Chromium parses a full form in sequence and uses the field order as context. The runtime looks at one field at a time. Thus `fields.ts` sets its own order of the classes, and it adds rules of its own:

- `autocomplete` tokens, input types and groups of one-character boxes come before the label patterns.
- The first label rule finds a code that someone sent: a code word (code, OTP, one-time, कोड, ओटीपी) and, in the same text, a sent word (sent, send, received, texted, SMS, WhatsApp, भेज) or a phone or email word. This rule gives `otp`, so the label "Enter the code sent to your phone" does not give `phone`. A country, dial, area, ISD or STD code is not a code word.
- The next rule gives `cvv` for card context only: CVV, CVC, CID, card verification, card security or security code. Chromium takes the word "verification" alone as a CVV, because Chromium knows that the form is a card form. The runtime looks at one field, so the word "verification" alone gives `otp`.
- Rules for the UPI PIN, the PAN and the Aadhaar number.
- Hindi labels for the one-time code, the card number, the CVV, the UPI PIN, the phone and the address.

`fields.ts` matches each pattern without case against the label, the placeholder, the `name` and the `id` of the field.

## Update the subset

1. Get the file from a new Chromium commit.
2. Copy the `positive_pattern` strings of the types in the table again.
3. Change the commit and the dates in this file.
4. Run `npm test` and `npm run test:runtime`.
