import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';

import 'api_client.dart';
import 'feature_widgets.dart';

const businessTypes = {
  'food': 'Ăn uống',
  'stay': 'Lưu trú',
  'activity': 'Tham quan',
};

Future<Position> currentBusinessPosition() async {
  if (!await Geolocator.isLocationServiceEnabled()) {
    throw ApiException(0, 'GPS_OFF', 'Hãy bật định vị trên điện thoại.');
  }
  var permission = await Geolocator.checkPermission();
  if (permission == LocationPermission.denied) {
    permission = await Geolocator.requestPermission();
  }
  if (permission != LocationPermission.always &&
      permission != LocationPermission.whileInUse) {
    throw ApiException(0, 'GPS_DENIED', 'Hãy cấp quyền vị trí cho PlanTravel.');
  }
  return Geolocator.getCurrentPosition(
    locationSettings: const LocationSettings(
      accuracy: LocationAccuracy.high,
      timeLimit: Duration(seconds: 20),
    ),
  );
}

class BusinessFeature extends StatefulWidget {
  final ApiClient api;
  const BusinessFeature(this.api, {super.key});
  @override
  State<BusinessFeature> createState() => _BusinessFeatureState();
}

class _BusinessFeatureState extends State<BusinessFeature> with FeatureRequest {
  List<Json>? items;
  bool canRegisterBusiness = false;
  String? type;
  String query = '';
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() => run(() async {
    items = records(await widget.api.request('GET', '/business'));
    canRegisterBusiness = false;
    if (widget.api.signedIn) {
      final account = await widget.api.request('GET', '/auth/me');
      final role = account is Map ? account['role'] : null;
      canRegisterBusiness = role == 2 || role == 'business';
    }
  });

  @override
  Widget build(BuildContext context) {
    final results = (items ?? []).where(
      (item) =>
          (type == null || item['type'] == type) &&
          "${item['name']} ${item['address'] ?? ''}".toLowerCase().contains(
            query,
          ),
    );
    return FeatureList(
      refresh: load,
      busy: busy,
      error: error,
      children: [
        TextField(
          decoration: const InputDecoration(
            labelText: 'Tên cơ sở hoặc địa chỉ',
            prefixIcon: Icon(Icons.search),
          ),
          onChanged: (value) =>
              setState(() => query = value.trim().toLowerCase()),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          children: [
            ChoiceChip(
              label: const Text('Tất cả'),
              selected: type == null,
              onSelected: (_) => setState(() => type = null),
            ),
            for (final entry in businessTypes.entries)
              ChoiceChip(
                label: Text(entry.value),
                selected: type == entry.key,
                onSelected: (_) => setState(() => type = entry.key),
              ),
          ],
        ),
        if (items != null && results.isEmpty)
          const Padding(
            padding: EdgeInsets.all(16),
            child: Text('Không tìm thấy cơ sở phù hợp.'),
          ),
        for (final item in results)
          ListTile(
            leading: const Icon(Icons.storefront_outlined),
            trailing: const Icon(Icons.chevron_right),
            title: Text(item['name'].toString()),
            subtitle: Text((item['address'] ?? '').toString()),
            onTap: () => Navigator.push<void>(
              context,
              MaterialPageRoute(
                builder: (_) =>
                    BusinessDetails(widget.api, item['id'].toString()),
              ),
            ),
          ),
        if (canRegisterBusiness)
          OutlinedButton(
            onPressed: () => Navigator.push<void>(
              context,
              MaterialPageRoute(
                builder: (_) => Scaffold(
                  appBar: AppBar(title: const Text('Đăng ký doanh nghiệp')),
                  body: RegistrationFeature(widget.api),
                ),
              ),
            ),
            child: const Text('Đăng ký doanh nghiệp'),
          ),
        if (widget.api.signedIn && !canRegisterBusiness && !busy)
          const Text(
            'Đăng ký vai trò Business trong hồ sơ trên web trước khi nộp hồ sơ doanh nghiệp.',
          ),
      ],
    );
  }
}

class BusinessDetails extends StatefulWidget {
  final ApiClient api;
  final String id;
  const BusinessDetails(this.api, this.id, {super.key});
  @override
  State<BusinessDetails> createState() => _BusinessDetailsState();
}

class _BusinessDetailsState extends State<BusinessDetails> with FeatureRequest {
  Json? data;
  String? visit;
  var rating = 5;
  final review = TextEditingController();
  String get path => '/business/${widget.id}';
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    review.dispose();
    super.dispose();
  }

  Future<void> fetch() async {
    data = await widget.api.request('GET', path) as Json;
  }

  Future<void> load() => run(fetch);

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(data?['name']?.toString() ?? 'Cơ sở du lịch')),
    body: FeatureList(
      refresh: load,
      busy: busy,
      error: error,
      children: [
        if (data != null) ...[
          featurePhoto(imageAddress(widget.api, data!['imageUrl'])),
          for (final key in [
            'address',
            'openingHours',
            'contact',
            'description',
          ])
            if (data![key]?.toString().isNotEmpty == true)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(data![key].toString()),
              ),
          if (data!['priceMin'] != null)
            Text("Giá từ ${data!['priceMin']} ${data!['priceUnit'] ?? 'VND'}"),
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: busy
                ? null
                : () => run(() async {
                    final position = await currentBusinessPosition();
                    final result = await widget.api.request(
                      'POST',
                      '$path/checkins',
                      body: {
                        'latitude': position.latitude,
                        'longitude': position.longitude,
                        'accuracyMeters': position.accuracy,
                        'capturedAt': position.timestamp
                            .toUtc()
                            .toIso8601String(),
                      },
                    ) as Json;
                    visit = result['id'].toString();
                    feedback('Đã xác nhận ghé thăm.');
                  }),
            icon: const Icon(Icons.my_location),
            label: const Text('Xác nhận ghé thăm'),
          ),
          if (visit != null) ...[
            DropdownButtonFormField<int>(
              initialValue: rating,
              decoration: const InputDecoration(labelText: 'Điểm đánh giá'),
              items: [
                for (var n = 1; n <= 5; n++)
                  DropdownMenuItem(value: n, child: Text('$n sao')),
              ],
              onChanged: busy
                  ? null
                  : (value) => setState(() => rating = value!),
            ),
            const SizedBox(height: 8),
            featureField(review, 'Nhận xét', lines: 3),
            OutlinedButton(
              onPressed: busy
                  ? null
                  : () => run(() async {
                      await widget.api.request(
                        'PUT',
                        '$path/reviews/$visit',
                        body: {'rating': rating, 'content': review.text.trim()},
                      );
                      if (mounted) review.clear();
                      await fetch();
                      feedback('Đã lưu đánh giá.');
                    }),
              child: const Text('Gửi đánh giá'),
            ),
          ],
          for (final entry in records(data!['reviews']))
            ListTile(
              title: Text(
                "${entry['author']?['name'] ?? 'Khách'} · ${entry['rating']} sao",
              ),
              subtitle: Text(entry['content']?.toString() ?? ''),
            ),
        ],
      ],
    ),
  );
}

class RegistrationFeature extends StatefulWidget {
  final ApiClient api;
  const RegistrationFeature(this.api, {super.key});
  @override
  State<RegistrationFeature> createState() => _RegistrationFeatureState();
}

class _RegistrationFeatureState extends State<RegistrationFeature>
    with FeatureRequest {
  final form = GlobalKey<FormState>();
  static const labels = {
    'name': 'Tên cơ sở',
    'legalName': 'Tên pháp lý',
    'taxCode': 'Mã số thuế',
    'address': 'Địa chỉ',
    'contact': 'Thông tin liên hệ',
    'representativeProof': 'Quyền đại diện',
    'description': 'Giới thiệu',
  };
  static const evidenceKinds = {
    'legal': 'Giấy tờ pháp lý',
    'operation': 'Ảnh hoạt động',
    'representative': 'Giấy tờ đại diện',
  };
  final fields = {for (final key in labels.keys) key: TextEditingController()};
  final latitude = TextEditingController(), longitude = TextEditingController();
  String type = 'food';
  Json? application;
  List<Json>? previous;
  bool creating = false;
  bool? canRegister;
  bool get editable => ['draft', 'needs_info'].contains(application?['status']);
  String get path => "/business/applications/${application!['id']}";

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    for (final field in [...fields.values, latitude, longitude]) {
      field.dispose();
    }
    super.dispose();
  }

  Future<void> fetch() async {
    final result = await widget.api.request('GET', '/business/mine') as Json;
    canRegister = result['activePlan'] != null;
    previous = records(result['applications']);
    final id = application?['id'];
    if (id != null) {
      application =
          previous!.where((item) => item['id'] == id).firstOrNull ??
          application;
    }
  }

  Future<void> load() => run(fetch);
  void edit(Json? item) {
    setState(() {
      application = item;
      creating = item == null;
      final payload = item?['payload'] as Json? ?? {};
      type = payload['type']?.toString() ?? 'food';
      for (final entry in fields.entries) {
        entry.value.text = payload[entry.key]?.toString() ?? '';
      }
      latitude.text = payload['latitude']?.toString() ?? '';
      longitude.text = payload['longitude']?.toString() ?? '';
    });
  }

  void save() {
    if (!form.currentState!.validate()) return;
    final lat = double.tryParse(latitude.text.trim()),
        lng = double.tryParse(longitude.text.trim());
    if (lat == null ||
        lng == null ||
        !lat.isFinite ||
        !lng.isFinite ||
        lat.abs() > 90 ||
        lng.abs() > 180) {
      feedback('Nhập tọa độ cơ sở hợp lệ.');
      return;
    }
    run(() async {
      application = await widget.api.request(
        creating ? 'POST' : 'PUT',
        creating ? '/business/applications' : path,
        body: {
          ...?application?['payload'] as Json?,
          for (final entry in fields.entries)
            entry.key: entry.value.text.trim(),
          'kind': application?['kind'] ?? 'new',
          'type': type,
          'latitude': lat,
          'longitude': lng,
        },
      ) as Json;
      creating = false;
      await fetch();
      feedback('Đã lưu hồ sơ.');
    });
  }

  void attach(String kind) => run(() async {
    final files = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp'],
    );
    if (files.isEmpty || !mounted) return;
    final file = files.single;
    final size = await file.length();
    if (size == null || size < 1 || size > 8 * 1024 * 1024) {
      throw ApiException(0, 'FILE_SIZE', 'Hãy chọn tệp từ 1 byte đến 8 MB.');
    }
    final mime = {
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'webp': 'image/webp',
      'pdf': 'application/pdf',
    }[file.extension?.toLowerCase()];
    if (mime == null) {
      throw ApiException(0, 'FILE_TYPE', 'Định dạng tệp chưa được hỗ trợ.');
    }
    final bytes = await file.readAsBytes();
    await widget.api.request(
      'POST',
      '$path/evidence',
      body: {
        'kind': kind,
        'filename': file.name,
        'data': 'data:$mime;base64,${base64Encode(bytes)}',
      },
    );
    await fetch();
  });
  @override
  Widget build(BuildContext context) => Form(
    key: form,
    child: FeatureList(
      refresh: load,
      busy: busy,
      error: error,
      children: [
        if (canRegister == false)
          const Text(
            'Đăng ký vai trò Business trong hồ sơ trên web trước khi nộp hồ sơ doanh nghiệp.',
          )
        else if (canRegister == true && application == null && !creating) ...[
          if (previous?.isEmpty == true) const Text('Bạn chưa có hồ sơ.'),
          for (final item in previous ?? <Json>[])
            ListTile(
              title: Text(item['payload']['name'].toString()),
              subtitle: Text(statusLabel(item['status'])),
              onTap: busy ? null : () => edit(item),
            ),
          FilledButton(
            onPressed: busy ? null : () => edit(null),
            child: const Text('Tạo hồ sơ cơ sở'),
          ),
        ] else if (canRegister == true) ...[
          TextButton(
            onPressed: busy
                ? null
                : () => setState(() {
                    application = null;
                    creating = false;
                  }),
            child: const Text('Về danh sách hồ sơ'),
          ),
          if (application != null) ...[
            Text(
              statusLabel(application!['status']),
              style: Theme.of(context).textTheme.titleLarge,
            ),
            if (application!['reason'] != null)
              Text(application!['reason'].toString()),
          ],
          if (creating || editable) ...[
            for (final entry in labels.entries)
              featureField(
                fields[entry.key]!,
                entry.value,
                required: entry.key != 'description',
              ),
            DropdownButtonFormField<String>(
              initialValue: type,
              decoration: const InputDecoration(labelText: 'Loại hình'),
              items: [
                for (final entry in businessTypes.entries)
                  DropdownMenuItem(value: entry.key, child: Text(entry.value)),
              ],
              onChanged: busy ? null : (value) => setState(() => type = value!),
            ),
            const SizedBox(height: 12),
            featureField(
              latitude,
              'Vĩ độ',
              required: true,
              keyboard: const TextInputType.numberWithOptions(
                decimal: true,
                signed: true,
              ),
            ),
            featureField(
              longitude,
              'Kinh độ',
              required: true,
              keyboard: const TextInputType.numberWithOptions(
                decimal: true,
                signed: true,
              ),
            ),
            TextButton.icon(
              onPressed: busy
                  ? null
                  : () => run(() async {
                      final position = await currentBusinessPosition();
                      if (!mounted) return;
                      latitude.text = position.latitude.toString();
                      longitude.text = position.longitude.toString();
                    }),
              icon: const Icon(Icons.my_location),
              label: const Text('Dùng vị trí hiện tại'),
            ),
            FilledButton(
              onPressed: busy ? null : save,
              child: const Text('Lưu hồ sơ'),
            ),
          ],
          if (application != null) ...[
            for (final item in records(application!['evidence']))
              ListTile(
                title: Text(item['filename'].toString()),
                subtitle: Text(evidenceKinds[item['kind']] ?? 'Tệp minh chứng'),
              ),
            if (editable) ...[
              for (final entry in evidenceKinds.entries)
                OutlinedButton.icon(
                  onPressed: busy ? null : () => attach(entry.key),
                  icon: const Icon(Icons.attach_file),
                  label: Text(entry.value),
                ),
              FilledButton(
                onPressed:
                    busy ||
                        !evidenceKinds.keys.every(
                          (kind) =>
                              records(application!['evidence'])
                                  .any((file) => file['kind'] == kind),
                        )
                    ? null
                    : () => run(() async {
                        application = await widget.api.request(
                          'POST',
                          '$path/submit',
                        ) as Json;
                        await fetch();
                        feedback('Đã gửi hồ sơ chờ duyệt.');
                      }),
                child: const Text('Gửi duyệt'),
              ),
            ],
          ],
        ],
      ],
    ),
  );

  String statusLabel(dynamic status) =>
      const {
        'draft': 'Bản nháp',
        'pending': 'Chờ duyệt',
        'needs_info': 'Cần bổ sung',
        'approved': 'Đã duyệt',
        'rejected': 'Đã từ chối',
      }[status] ??
      status.toString();
}
