import 'package:flutter/cupertino.dart';
import 'package:flutter/foundation.dart';

void main() {
  runApp(const PreviewApp());
}

/// Reports what the preview gave it in the page title, which the tests read.
class PreviewApp extends StatelessWidget {
  const PreviewApp({super.key});

  @override
  Widget build(BuildContext context) {
    return CupertinoApp(
      title: 'Preview',
      home: Builder(
        builder: (context) {
          final media = MediaQuery.of(context);
          final report = 'v1 ${defaultTargetPlatform.name} top=${media.padding.top.round()} bottom=${media.padding.bottom.round()}';
          return Title(
            title: report,
            color: const Color(0xFF007AFF),
            child: CupertinoPageScaffold(
              navigationBar: const CupertinoNavigationBar(middle: Text('Preview')),
              child: Center(child: Text(report)),
            ),
          );
        },
      ),
    );
  }
}
