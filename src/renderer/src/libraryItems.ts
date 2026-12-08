// Contents of the Library. Every item must type-check against the SwiftUI stubs and render in previews.
export type Group = 'Liquid Glass' | 'Views' | 'Modifiers';
export interface LibraryItem { group: Group; name: string; detail: string; code: string }

const view = (name: string, detail: string, code: string): LibraryItem => ({ group: 'Views', name, detail, code });
const modifier = (name: string, detail: string, code: string): LibraryItem => ({ group: 'Modifiers', name, detail, code });
const glass = (name: string, detail: string, code: string): LibraryItem => ({ group: 'Liquid Glass', name, detail, code });

export const LIBRARY: LibraryItem[] = [
  glass('Floating Glass Tab Bar', 'Glass capsule of tabs with a separate search button', `GlassEffectContainer(spacing: 8) {
    HStack(spacing: 10) {
        HStack(spacing: 32) {
            Button("Home", systemImage: "house.fill") { }
            Button("Favorites", systemImage: "heart") { }
            Button("Profile", systemImage: "person") { }
        }
        .padding(.horizontal, 26)
        .frame(height: 56)
        .glassEffect(.regular.interactive())
        Button("Search", systemImage: "magnifyingglass") { }
            .frame(width: 56, height: 56)
            .glassEffect(.regular.interactive(), in: .circle)
    }
    .font(.title3)
    .labelStyle(.iconOnly)
    .tint(.primary)
}`),
  glass('Glass Card', 'Title and text on a rounded glass panel', `VStack(alignment: .leading, spacing: 6) {
    Text("Title").font(.headline)
    Text("Description").font(.subheadline).foregroundStyle(.secondary)
}
.padding(20)
.frame(maxWidth: .infinity, alignment: .leading)
.glassEffect(.regular, in: .rect(cornerRadius: 24))`),
  glass('Glass Action Pill', 'Two actions that share one piece of glass', `HStack(spacing: 24) {
    Button("Like", systemImage: "heart") { }
    Button("Share", systemImage: "square.and.arrow.up") { }
}
.labelStyle(.iconOnly)
.tint(.primary)
.padding(.horizontal, 22)
.padding(.vertical, 14)
.glassEffect(.regular.interactive())`),
  glass('Glass Button', 'Button with the glass style', `Button("Continue") { }
    .buttonStyle(.glass)`),
  glass('Prominent Glass Button', 'Tinted glass for the main action', `Button("Get Started") { }
    .buttonStyle(.glassProminent)
    .controlSize(.large)`),
  glass('Version Check', 'Glass on iOS 26, a material on older versions', `if #available(iOS 26.0, *) {
    Text("Hello").padding().glassEffect()
} else {
    Text("Hello").padding().background(.ultraThinMaterial, in: .capsule)
}`),
  view('Text', 'One or more lines of read-only text', 'Text("Hello")'),
  view('Image', 'An SF Symbol', 'Image(systemName: "star.fill")'),
  view('Button', 'Performs an action when tapped', 'Button("Button") { }'),
  view('Label', 'Icon with a title', 'Label("Label", systemImage: "bolt.fill")'),
  view('Vertical Stack', 'Arranges views in a column', 'VStack(spacing: 8) {\n    Text("One")\n    Text("Two")\n}'),
  view('Horizontal Stack', 'Arranges views in a row', 'HStack(spacing: 8) {\n    Text("One")\n    Text("Two")\n}'),
  view('Depth Stack', 'Layers views on top of each other', 'ZStack {\n    Color.blue\n    Text("Front")\n}'),
  view('List', 'Rows of data in a scrolling column', 'List(1..<6, id: \\.self) { item in\n    Text("Row \\(item)")\n}'),
  view('Scroll View', 'Scrollable content', 'ScrollView {\n    VStack {\n        Text("Content")\n    }\n}'),
  view('Spacer', 'Flexible space', 'Spacer()'),
  view('Divider', 'A thin separator', 'Divider()'),
  view('Rounded Rectangle', 'A filled shape', 'RoundedRectangle(cornerRadius: 16)\n    .fill(.blue)\n    .frame(height: 80)'),
  modifier('Padding', 'Adds space around the view', '.padding()'),
  modifier('Background', 'Colour behind the view', '.background(.blue)'),
  modifier('Glass Effect', 'Liquid Glass behind the view (iOS 26)', '.glassEffect()'),
  modifier('Material', 'Frosted background on every iOS version', '.background(.ultraThinMaterial, in: .rect(cornerRadius: 16))'),
  modifier('Font', 'Text style', '.font(.headline)'),
  modifier('Foreground Style', 'Colour of text and symbols', '.foregroundStyle(.secondary)'),
  modifier('Frame', 'Fixed size', '.frame(width: 100, height: 100)'),
  modifier('Clip Shape', 'Rounds the corners', '.clipShape(.rect(cornerRadius: 12))'),
  modifier('Shadow', 'Drop shadow', '.shadow(radius: 8)'),
];
