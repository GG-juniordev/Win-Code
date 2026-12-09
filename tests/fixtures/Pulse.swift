import SwiftUI

struct PulseView: View {
    @State private var tapCount = 0
    @State private var isPulsing = false
    @State private var showDetails = false

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [.indigo, .purple, .blue],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            .ignoresSafeArea()

            Circle()
                .fill(.pink.opacity(0.6))
                .frame(width: 280, height: 280)
                .blur(radius: 60)
                .offset(x: isPulsing ? -100 : -60, y: isPulsing ? -220 : -160)

            Circle()
                .fill(.cyan.opacity(0.6))
                .frame(width: 250, height: 250)
                .blur(radius: 60)
                .offset(x: isPulsing ? 110 : 70, y: isPulsing ? 200 : 140)

            VStack(spacing: 24) {
                Image(systemName: "globe.europe.africa.fill")
                    .font(.system(size: 64))
                    .foregroundStyle(.white)
                    .symbolEffect(.bounce, value: tapCount)
                    .padding(24)
                    .glassEffect(in: .circle)

                VStack(spacing: 12) {
                    Text("Hello, World!")
                        .font(.largeTitle.bold())
                        .foregroundStyle(.white)

                    Text("Hai premuto il bottone \(tapCount) volte")
                        .font(.subheadline)
                        .foregroundStyle(.white.opacity(0.8))

                    if showDetails {
                        Text("Liquid Glass attivo ✨")
                            .font(.caption.monospaced())
                            .foregroundStyle(.white.opacity(0.9))
                            .transition(.scale.combined(with: .opacity))
                    }
                }
                .padding(24)
                .frame(maxWidth: .infinity)
                .glassEffect(in: .rect(cornerRadius: 24.0))

                HStack(spacing: 16) {
                    Button {
                        withAnimation(.spring(duration: 0.4)) {
                            tapCount += 1
                        }
                    } label: {
                        Label("Tocca qui", systemImage: "sparkles")
                            .font(.headline)
                            .foregroundStyle(.white)
                            .padding(.horizontal, 20)
                            .padding(.vertical, 14)
                    }
                    .glassEffect(in: .capsule)

                    Button {
                        withAnimation(.snappy) {
                            showDetails.toggle()
                        }
                    } label: {
                        Image(systemName: showDetails ? "eye.slash" : "eye")
                            .font(.headline)
                            .foregroundStyle(.white)
                            .padding(14)
                    }
                    .glassEffect(in: .circle)
                }
            }
            .padding(24)
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 4).repeatForever(autoreverses: true)) {
                isPulsing.toggle()
            }
        }
    }
}

#Preview {
    PulseView()
}
