import 'package:flutter/cupertino.dart';
import 'package:flutter/foundation.dart';

void main() {
  runApp(const PreviewApp());
}

/// What the app has seen, which the page title reports for the tests to read.
class Seen {
  static int depth = 1;
  static double scroll = 0;
  static double scale = 1;
  static String life = 'resumed';
  static final notifier = ValueNotifier(0);
  static void changed() => notifier.value++;
}

class PreviewApp extends StatefulWidget {
  const PreviewApp({super.key});

  @override
  State<PreviewApp> createState() => _PreviewAppState();
}

class _PreviewAppState extends State<PreviewApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    Seen.life = state.name;
    Seen.changed();
  }

  @override
  Widget build(BuildContext context) {
    return CupertinoApp(
      title: 'Preview',
      navigatorObservers: [_Depth()],
      home: const Home(),
    );
  }
}

class _Depth extends NavigatorObserver {
  @override
  void didPush(Route route, Route? previousRoute) { if (previousRoute != null) { Seen.depth++; Seen.changed(); } }
  @override
  void didPop(Route route, Route? previousRoute) { Seen.depth--; Seen.changed(); }
}

class Home extends StatefulWidget {
  const Home({super.key});

  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  final text = TextEditingController();
  final scroller = ScrollController();

  @override
  void initState() {
    super.initState();
    text.addListener(Seen.changed);
    scroller.addListener(() { Seen.scroll = scroller.offset; Seen.changed(); });
  }

  @override
  Widget build(BuildContext context) {
    // Read above the SafeArea and scaffold, which take padding and insets out of the MediaQuery below them.
    final media = MediaQuery.of(context);
    // Room for the keyboard comes from the scaffold, which shrinks by MediaQuery.viewInsets.bottom.
    return CupertinoPageScaffold(
      navigationBar: CupertinoNavigationBar(
        middle: const Text('Preview'),
        trailing: CupertinoButton(padding: EdgeInsets.zero, child: const Text('Next'), onPressed: () => Navigator.of(context).push(CupertinoPageRoute(builder: (_) => const Detail()))),
      ),
      child: SafeArea(
        child: Column(
          children: [
            Padding(padding: const EdgeInsets.all(16), child: SizedBox(height: 40, child: CupertinoTextField(controller: text, placeholder: 'Type here'))),
            GestureDetector(
              onScaleUpdate: (d) { if (d.pointerCount > 1) { Seen.scale = d.scale; Seen.changed(); } },
              child: Container(height: 200, color: const Color(0xFFE5E5EA), alignment: Alignment.center, child: const Text('Pinch')),
            ),
            Expanded(child: ListView.builder(controller: scroller, itemCount: 200, itemExtent: 44, itemBuilder: (_, i) => Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Align(alignment: Alignment.centerLeft, child: Text('Row $i'))))),
            ValueListenableBuilder(
              valueListenable: Seen.notifier,
              builder: (context, _, __) {
                final report = 'v1 ${defaultTargetPlatform.name} top=${media.viewPadding.top.round()} bottom=${media.viewPadding.bottom.round()}'
                    ' | kb=${media.viewInsets.bottom.round()} life=${Seen.life} depth=${Seen.depth} scroll=${Seen.scroll.round()} scale=${Seen.scale.toStringAsFixed(2)} text=${text.text}';
                return Title(title: report, color: const Color(0xFF007AFF), child: const SizedBox.shrink());
              },
            ),
          ],
        ),
      ),
    );
  }
}

class Detail extends StatelessWidget {
  const Detail({super.key});

  @override
  Widget build(BuildContext context) {
    return const CupertinoPageScaffold(navigationBar: CupertinoNavigationBar(middle: Text('Detail')), child: Center(child: Text('Detail')));
  }
}
