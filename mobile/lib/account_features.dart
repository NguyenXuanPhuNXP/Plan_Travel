import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart';

class ProfileFeatures extends StatefulWidget {
  final ApiClient api;
  const ProfileFeatures(this.api, {super.key});
  @override
  State<ProfileFeatures> createState() => _ProfileFeaturesState();
}

class _ProfileFeaturesState extends State<ProfileFeatures> with FeatureRequest {
  final form = GlobalKey<FormState>(), security = GlobalKey<FormState>();
  final name = TextEditingController(),
      email = TextEditingController(),
      phone = TextEditingController();
  final current = TextEditingController(),
      password = TextEditingController(),
      confirm = TextEditingController();
  Json? profile;
  bool inApp = true, byEmail = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    for (final input in [name, email, phone, current, password, confirm]) {
      input.dispose();
    }
    super.dispose();
  }

  Future<void> load() => run(() async {
    final data = await widget.api.request('GET', '/auth/me') as Json;
    if (!mounted) return;
    profile = data;
    name.text = data['fullName']?.toString() ?? '';
    email.text = data['email']?.toString() ?? '';
    phone.text = data['phone']?.toString() ?? '';
    inApp = data['notifyInApp'] != false;
    byEmail = data['notifyByEmail'] == true;
  });
  void save() {
    if (!form.currentState!.validate()) return;
    run(() async {
      final data = await widget.api.request(
        'PATCH',
        '/auth/profile',
        body: {
          'fullName': name.text.trim(),
          'email': email.text.trim(),
          'phone': phone.text.trim(),
          'avatarUrl': profile?['avatarUrl'],
          'notifyInApp': inApp,
          'notifyByEmail': byEmail,
        },
      ) as Json;
      await widget.api.updateSessionUser(data);
      if (mounted) profile = data;
      feedback('Đã lưu hồ sơ.');
    });
  }

  void changePassword() {
    if (!security.currentState!.validate()) return;
    if (password.text.length < 6 || password.text != confirm.text) {
      feedback('Mật khẩu mới cần ít nhất 6 ký tự và phải khớp phần xác nhận.');
      return;
    }
    run(() async {
      await widget.api.request(
        'PATCH',
        '/auth/change-password',
        body: {
          'currentPassword': current.text,
          'newPassword': password.text,
          'confirmPassword': confirm.text,
        },
      );
      if (!mounted) return;
      current.clear();
      password.clear();
      confirm.clear();
      feedback('Đã đổi mật khẩu.');
    });
  }

  @override
  Widget build(BuildContext context) => FeatureList(
    refresh: load,
    busy: busy,
    error: error,
    children: [
      if (profile != null) ...[
        Form(
          key: form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              featureField(name, 'Họ và tên', required: true),
              featureField(
                email,
                'Email',
                required: true,
                keyboard: TextInputType.emailAddress,
              ),
              featureField(
                phone,
                'Số điện thoại',
                keyboard: TextInputType.phone,
              ),
              SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                title: const Text('Thông báo trong ứng dụng'),
                value: inApp,
                onChanged: busy
                    ? null
                    : (value) => setState(() => inApp = value),
              ),
              SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                title: const Text('Nhận cập nhật qua email'),
                value: byEmail,
                onChanged: busy
                    ? null
                    : (value) => setState(() => byEmail = value),
              ),
              FilledButton(
                onPressed: busy ? null : save,
                child: const Text('Lưu hồ sơ'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 24),
        if (profile?['hasPassword'] != false)
          Form(
            key: security,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                featureField(
                  current,
                  'Mật khẩu hiện tại',
                  required: true,
                  secret: true,
                ),
                featureField(
                  password,
                  'Mật khẩu mới',
                  required: true,
                  secret: true,
                ),
                featureField(
                  confirm,
                  'Nhập lại mật khẩu mới',
                  required: true,
                  secret: true,
                ),
                OutlinedButton(
                  onPressed: busy ? null : changePassword,
                  child: const Text('Đổi mật khẩu'),
                ),
              ],
            ),
          ),
      ],
    ],
  );
}

class NotificationsFeature extends StatefulWidget {
  final ApiClient api;
  const NotificationsFeature(this.api, {super.key});
  @override
  State<NotificationsFeature> createState() => _NotificationsFeatureState();
}

class _NotificationsFeatureState extends State<NotificationsFeature>
    with FeatureRequest {
  Json? data;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> fetch() async {
    data = await widget.api.request('GET', '/friends/notifications') as Json;
  }

  Future<void> load() => run(fetch);

  @override
  Widget build(BuildContext context) {
    final notices = records(data?['notifications']);
    final requests = records(data?['friendRequests']);
    return FeatureList(
      refresh: load,
      busy: busy,
      error: error,
      children: [
        if (notices.any((item) => item['isRead'] != true))
          TextButton(
            onPressed: busy
                ? null
                : () => run(() async {
                    await widget.api.request(
                      'POST',
                      '/friends/notifications/read',
                    );
                    await fetch();
                  }),
            child: const Text('Đánh dấu đã đọc tất cả'),
          ),
        if (data != null && notices.isEmpty && requests.isEmpty)
          const Text('Bạn chưa có thông báo.'),
        for (final request in requests)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('${request['user']['name']} muốn kết bạn'),
                  Wrap(
                    spacing: 8,
                    children: [
                      for (final (action, label) in [
                        ('accept', 'Chấp nhận'),
                        ('reject', 'Từ chối'),
                      ])
                        TextButton(
                          onPressed: busy
                              ? null
                              : () => run(() async {
                                  await widget.api.request(
                                    'POST',
                                    '/friends/$action/${request['id']}',
                                  );
                                  await fetch();
                                }),
                          child: Text(label),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        for (final note in notices)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(
              note['isRead'] == true
                  ? Icons.notifications_none
                  : Icons.notifications_active_outlined,
            ),
            title: Text(note['title'].toString()),
            subtitle: Text(
              '${note['message'] ?? ''}\n${displayDate(note['createdAt'])}',
            ),
          ),
      ],
    );
  }
}
