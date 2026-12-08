// Minimal compiler plugin that expands `#Preview` to nothing.
//
// It speaks the compiler's plugin wire format directly (8-byte little-endian
// length followed by JSON), which avoids building swift-syntax. The compiler
// type-checks the macro's arguments itself, so preview bodies still get real
// diagnostics and completion.
import CRT
import Foundation

_ = _setmode(_fileno(stdin), _O_BINARY)
_ = _setmode(_fileno(stdout), _O_BINARY)

func readExactly(_ count: Int) -> Data? {
    var bytes = [UInt8](repeating: 0, count: count)
    var offset = 0
    while offset < count {
        let n = bytes.withUnsafeMutableBytes { fread($0.baseAddress! + offset, 1, count - offset, stdin) }
        if n == 0 { return nil }
        offset += n
    }
    return Data(bytes)
}

func send(_ object: [String: Any]) {
    guard let body = try? JSONSerialization.data(withJSONObject: object) else { return }
    var length = UInt64(body.count).littleEndian
    _ = withUnsafeBytes(of: &length) { fwrite($0.baseAddress!, 1, 8, stdout) }
    _ = body.withUnsafeBytes { fwrite($0.baseAddress!, 1, body.count, stdout) }
    fflush(stdout)
}

while let header = readExactly(8) {
    let length = header.enumerated().reduce(UInt64(0)) { $0 | UInt64($1.element) << UInt64($1.offset * 8) }
    guard let body = readExactly(Int(length)),
          let message = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
          let kind = message.keys.first else { break }
    switch kind {
    case "getCapability":
        send(["getCapabilityResult": ["capability": ["protocolVersion": 7]]])
    case "expandFreestandingMacro", "expandAttachedMacro":
        send(["expandMacroResult": ["expandedSource": "", "diagnostics": [Any]()]])
    default:
        send(["expandMacroResult": ["diagnostics": [Any]()]])
    }
}
