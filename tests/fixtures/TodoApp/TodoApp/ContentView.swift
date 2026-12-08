import SwiftUI

struct ContentView: View {
    @State private var items: [TodoItem] = TodoItem.samples
    @State private var newTitle = ""
    @State private var showingSettings = false
    @AppStorage("accent") private var useAccent = true
    @Environment(\.colorScheme) private var colorScheme

    private var remaining: Int { items.filter { !$0.isDone }.count }

    var body: some View {
        NavigationStack {
            List {
                Section("Add") {
                    HStack {
                        TextField("New task", text: $newTitle)
                            .textFieldStyle(.roundedBorder)
                        Button("Add", systemImage: "plus", action: add)
                            .disabled(newTitle.isEmpty)
                    }
                }
                Section {
                    ForEach($items) { $item in
                        TodoRow(item: $item)
                    }
                    .onDelete { items.remove(atOffsets: $0) }
                } header: {
                    Text("\(remaining) remaining")
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Tasks")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showingSettings.toggle()
                    } label: {
                        Image(systemName: "gear")
                    }
                }
            }
            .sheet(isPresented: $showingSettings) {
                Form { Toggle("Use accent", isOn: $useAccent) }
                    .presentationDetents([.medium, .large])
            }
        }
        .tint(useAccent ? .orange : .blue)
    }

    private func add() {
        withAnimation(.spring(duration: 0.3)) {
            items.append(TodoItem(title: newTitle))
        }
        print("Added \(newTitle)")
        newTitle = ""
    }
}

struct TodoRow: View {
    @Binding var item: TodoItem

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: item.isDone ? "checkmark.circle.fill" : "circle")
                .foregroundStyle(item.isDone ? Color.green : Color.secondary)
                .font(.title3)
            Text(item.title)
                .strikethrough(item.isDone)
                .foregroundStyle(item.isDone ? .secondary : .primary)
            Spacer()
            if item.isDone {
                Text("Done").font(.caption).padding(.horizontal, 8).padding(.vertical, 2)
                    .background(.green.opacity(0.2), in: Capsule())
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { item.isDone.toggle() }
    }
}

#Preview {
    ContentView()
}

#Preview("Row", traits: .sizeThatFitsLayout) {
    TodoRow(item: .constant(TodoItem(title: "Milk")))
        .padding()
        .frame(maxWidth: .infinity)
        .background(LinearGradient(colors: [.blue, .purple], startPoint: .top, endPoint: .bottom))
        .clipShape(RoundedRectangle(cornerRadius: 12))
}
