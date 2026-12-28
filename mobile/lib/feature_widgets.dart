import 'package:flutter/material.dart';

import 'api_client.dart';

List<Json> records(dynamic value) => (value as List? ?? const []).cast<Json>();

String dayKey(DateTime day) => day.toIso8601String().split('T').first;

String displayDate(dynamic value) {
  final date = DateTime.tryParse('$value')?.toLocal();
  return date == null ? '' : '${date.day}/${date.month}/${date.year}';
}

class FeatureList extends StatelessWidget {
  final Future<void> Function() refresh;
  final List<Widget> children;
  final bool busy;
  final Object? error;
  final EdgeInsets padding;

  const FeatureList({
    super.key,
    required this.refresh,
    this.children = const [],
    this.busy = false,
    this.error,
    this.padding = const EdgeInsets.all(20),
  });

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: refresh,
    child: ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: padding,
      children: [
        if (busy) const LinearProgressIndicator(),
        if (error != null)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.error_outline),
            title: Text(error.toString()),
            trailing: TextButton(
              onPressed: busy ? null : refresh,
              child: const Text('Tải lại'),
            ),
          ),
        ...children,
      ],
    ),
  );
}

mixin FeatureRequest<T extends StatefulWidget> on State<T> {
  bool busy = false;
  Object? error;

  Future<void> run(Future<void> Function() action) async {
    if (busy || !mounted) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
    } catch (failure) {
      if (mounted) setState(() => error = failure);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void feedback(String message) {
    if (mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(message)));
    }
  }
}

Widget featureField(
  TextEditingController controller,
  String label, {
  bool required = false,
  bool secret = false,
  int lines = 1,
  TextInputType? keyboard,
}) => Padding(
  padding: const EdgeInsets.only(bottom: 12),
  child: TextFormField(
    controller: controller,
    obscureText: secret,
    maxLines: lines,
    keyboardType: keyboard,
    decoration: InputDecoration(labelText: label),
    validator: required
        ? (value) =>
              (value ?? '').trim().isEmpty ? 'Vui lòng nhập $label.' : null
        : null,
  ),
);

String? imageAddress(ApiClient api, dynamic value) {
  if (value is! String || value.isEmpty) return null;
  final uri = Uri.tryParse(api.base)?.resolve(value);
  return uri != null &&
          ['https', 'http'].contains(uri.scheme) &&
          uri.host.isNotEmpty
      ? uri.toString()
      : null;
}

Widget featurePhoto(String? url) => url == null
    ? const SizedBox.shrink()
    : Image.network(
        url,
        height: 172,
        fit: BoxFit.cover,
        width: double.infinity,
        errorBuilder: (_, _, _) => const SizedBox.shrink(),
      );
