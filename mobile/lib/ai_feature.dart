import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart';

class AiFeature extends StatefulWidget {
  final ApiClient api;
  final Future<void> Function() onTripChanged;
  const AiFeature(this.api, this.onTripChanged, {super.key});

  @override
  State<AiFeature> createState() => _AiFeatureState();
}

class _AiFeatureState extends State<AiFeature> with FeatureRequest {
  final form = GlobalKey<FormState>();
  final destination = TextEditingController();
  final budget = TextEditingController();
  final preferences = <String>{};
  int days = 3, travelers = 2;
  DateTime? departure;
  Json? generated, requested;
  bool saved = false;

  @override
  void dispose() {
    destination.dispose();
    budget.dispose();
    super.dispose();
  }

  Widget title(String text) => Padding(
    padding: const EdgeInsets.only(top: 24, bottom: 12),
    child: Text(text, style: Theme.of(context).textTheme.titleLarge),
  );

  Future<void> generate() async {
    if (!form.currentState!.validate()) return;
    final amount = int.tryParse(budget.text.trim());
    if (budget.text.trim().isNotEmpty && (amount == null || amount < 0)) {
      feedback('Nhập ngân sách hợp lệ.');
      return;
    }
    if (departure == null) {
      feedback('Hãy chọn ngày khởi hành.');
      return;
    }
    final input = <String, dynamic>{
      'region': destination.text.trim(),
      'days': days,
      'travelerCount': travelers,
      'budget': amount,
      'preferences': preferences.toList(),
      'startDate': dayKey(departure!),
      'endDate': dayKey(
        DateTime(departure!.year, departure!.month, departure!.day + days - 1),
      ),
    };
    await run(() async {
      final plan = await widget.api.request(
        'POST',
        '/suggestions/auto-plan',
        body: input,
      ) as Json;
      generated = plan;
      requested = input;
      saved = false;
    });
  }

  void save() => run(() async {
    final input = requested!;
    final start = DateTime.parse(input['startDate'] as String);
    final items = <Json>[];
    for (final (index, day) in records(generated!['days']).indexed) {
      final number = (day['dayNumber'] as num?)?.toInt() ?? index + 1;
      for (final item in records(day['items'])) {
        final id = (item['locationId'] ?? item['location']?['id']).toString();
        final name =
            item['locationName'] ??
            item['customName'] ??
            item['location']?['name'] ??
            item['name'];
        final from = stopTime(start, number, item['startTime']);
        var to = stopTime(start, number, item['endTime']);
        if (from != null && to != null && to.isBefore(from)) {
          to = DateTime(to.year, to.month, to.day + 1, to.hour, to.minute);
        }
        items.add({
          'day': number,
          if (RegExp(r'^[0-9]+$').hasMatch(id)) 'locationId': id,
          'customName': name ?? 'Điểm dừng',
          'startTime': from?.toUtc().toIso8601String(),
          'endTime': to?.toUtc().toIso8601String(),
          'durationMinutes': item['durationMinutes'],
          'travelMinutes': item['travelMinutesToNext'],
          'note': (item['note'] ?? '').toString().characters.take(450).join(),
        });
      }
    }
    if (items.isEmpty) throw StateError('Lịch trình chưa có điểm dừng.');
    await widget.api.request(
      'POST',
      '/itineraries',
      body: {
        'name': generated!['planName'] ?? input['region'],
        'destination': input['region'],
        'tripDate': input['startDate'],
        'startDate': input['startDate'],
        'endDate': input['endDate'],
        'totalDays': input['days'],
        'travelerCount': input['travelerCount'],
        'budget': input['budget'],
        'preferences': input['preferences'],
        'status': 'generated',
        'costScope': 'GROUP',
        'items': items,
      },
    );
    saved = true;
    await widget.onTripChanged();
    feedback('Đã lưu vào Chuyến đi của bạn.');
  });

  DateTime? stopTime(DateTime start, int day, dynamic value) {
    final match = RegExp(r'^([0-9]{1,2}):([0-9]{2})$')
        .firstMatch(value.toString());
    if (match == null) return null;
    return DateTime(
      start.year,
      start.month,
      start.day + day - 1,
      int.parse(match[1]!),
      int.parse(match[2]!),
    );
  }

  List<Widget> ai() => [
    Text(
      'Một hành trình theo cách của bạn',
      style: Theme.of(context).textTheme.headlineSmall
          ?.copyWith(fontWeight: FontWeight.w700),
    ),
    const SizedBox(height: 8),
    const Text('Chọn điểm đến, thời gian và những điều bạn yêu thích.'),
    title('Thông tin chuyến đi'),
    TextFormField(
      controller: destination,
      decoration: const InputDecoration(
        labelText: 'Bạn muốn đi đâu?',
        prefixIcon: Icon(Icons.place_outlined),
      ),
      validator: (value) => value!.trim().isEmpty ? 'Nhập điểm đến.' : null,
    ),
    const SizedBox(height: 16),
    DropdownButtonFormField<int>(
      initialValue: days,
      decoration: const InputDecoration(labelText: 'Số ngày'),
      items: [
        for (var n = 1; n <= 7; n++)
          DropdownMenuItem(value: n, child: Text('$n ngày')),
      ],
      onChanged: (value) => setState(() => days = value!),
    ),
    const SizedBox(height: 16),
    DropdownButtonFormField<int>(
      initialValue: travelers,
      decoration: const InputDecoration(labelText: 'Số người'),
      items: [
        for (var n = 1; n <= 10; n++)
          DropdownMenuItem(value: n, child: Text('$n người')),
      ],
      onChanged: (value) => setState(() => travelers = value!),
    ),
    const SizedBox(height: 16),
    TextFormField(
      controller: budget,
      keyboardType: TextInputType.number,
      decoration: const InputDecoration(
        labelText: 'Ngân sách dự kiến',
        suffixText: 'VND',
      ),
    ),
    title('Bạn thích trải nghiệm gì?'),
    Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final (key, label) in [
          ('nature', 'Thiên nhiên'),
          ('food', 'Ẩm thực'),
          ('culture', 'Văn hóa'),
          ('beach', 'Biển đảo'),
          ('relax', 'Nghỉ dưỡng'),
          ('photography', 'Chụp ảnh'),
        ])
          FilterChip(
            label: Text(label),
            selected: preferences.contains(key),
            onSelected: (selected) => setState(
              () => selected ? preferences.add(key) : preferences.remove(key),
            ),
          ),
      ],
    ),
    const SizedBox(height: 24),

    OutlinedButton.icon(
      onPressed: busy
          ? null
          : () async {
              final today = DateUtils.dateOnly(DateTime.now());
              final value = await showDatePicker(
                context: context,
                firstDate: today,
                lastDate: DateTime(today.year + 3),
                initialDate: departure ?? today,
              );
              if (mounted && value != null) setState(() => departure = value);
            },
      icon: const Icon(Icons.event_outlined),
      label: Text(
        departure == null
            ? 'Chọn ngày khởi hành'
            : displayDate(departure.toString()),
      ),
    ),
    FilledButton.icon(
      onPressed: busy ? null : generate,
      icon: const Icon(Icons.auto_awesome),
      label: Text(busy ? 'Đang xử lý…' : 'Tạo lịch trình'),
    ),
    if (generated != null) ...[
      title((generated!['planName'] ?? 'Lịch trình đề xuất').toString()),
      if (generated!['generationMethod'] == 'rule-based')
        const Text('Lịch trình được sắp xếp từ các điểm đến hiện có.'),
      for (final (index, day) in records(generated!['days']).indexed) ...[
        title("Ngày ${day['dayNumber'] ?? index + 1}"),
        for (final item in records(day['items']))
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.place_outlined),
            title: Text(
              (item['locationName'] ??
                      item['location']?['name'] ??
                      item['name'] ??
                      'Điểm dừng')
                  .toString(),
            ),
            subtitle: Text(
              "${item['startTime'] ?? ''} · ${item['note'] ?? ''}",
            ),
          ),
      ],
      FilledButton(
        onPressed: busy || saved ? null : save,
        child: Text(saved ? 'Đã lưu lịch trình' : 'Lưu lịch trình'),
      ),
    ],
  ];

  @override
  Widget build(BuildContext context) => Form(
    key: form,
    child: FeatureList(
      refresh: () async {},
      busy: busy,
      error: error,
      children: ai(),
    ),
  );
}
