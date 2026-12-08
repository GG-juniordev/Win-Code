import { describe, expect, it } from 'vitest';
import { lineCounts } from '../../src/main/services/testing';
import { findTests } from '../../src/renderer/src/tests';

describe('test discovery', () => {
  it('names tests the way Swift does', () => {
    const src = [
      'import Testing', '// @Test func no() {}', 'struct Helper { func x() {} }', '@Suite("A { b", .serialized)', 'struct Outer {', '  class func make() {}', '  struct Inner {', '    @Test(arguments: [1, 2], ["}", "("])', '    func pair(_ a: Int, with b: String = "x(") async throws {}', '  }', '}',
      'extension Outer { @Test func `raw name`() {} }', '@Test @MainActor func free() { func nested() {} }', 'final class Old: Base, XCTestCase {', '  func testOne() throws {}', '  func helper() {}', '  func testWith(_ a: Int) {}', '}',
    ].join('\n');
    expect(findTests(src).map((t) => [t.line, t.name, t.suite])).toEqual([[5, 'Outer', true], [7, 'Outer/Inner', true], [9, 'Outer/Inner/pair(_:with:)', false], [12, 'Outer', true], [12, 'Outer/`raw name`()', false], [13, 'free()', false], [14, 'Old', true], [15, 'Old/testOne', false]]);
  });
  it('turns coverage segments into line counts', () => {
    expect(lineCounts([[3, 39, 2, true, true, false], [4, 15, 1, true, true, false], [6, 6, 2, true, false, false], [8, 6, 0, true, true, false], [10, 2, 0, false, false, false], [12, 29, 0, true, true, false], [15, 2, 0, false, false, false]])).toEqual({ 3: 2, 4: 2, 5: 1, 6: 1, 7: 2, 8: 2, 9: 0, 10: 0, 12: 0, 13: 0, 14: 0, 15: 0 });
  });
});
