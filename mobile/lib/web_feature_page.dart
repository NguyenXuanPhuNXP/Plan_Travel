import 'package:flutter/material.dart';

import 'account_features.dart';
import 'ai_feature.dart';
import 'api_client.dart';
import 'business_feature.dart';
import 'community_feature.dart';
import 'messages_feature.dart';

enum WebFeature {
  ai('Lập kế hoạch (AI)', Icons.auto_awesome_outlined),
  community('Bản tin chuyến đi', Icons.newspaper_outlined),
  business('Cơ sở du lịch', Icons.storefront_outlined),
  registration('Đăng ký Business', Icons.add_business_outlined),
  notifications('Thông báo', Icons.notifications_outlined),
  messages('Tin nhắn', Icons.chat_bubble_outline_rounded),
  profile('Hồ sơ & cài đặt', Icons.manage_accounts_outlined);

  final String title;
  final IconData icon;
  const WebFeature(this.title, this.icon);
}

class WebFeaturePage extends StatelessWidget {
  final WebFeature feature;
  final ApiClient? api;
  final bool embedded;
  final Future<void> Function() onTripChanged;
  const WebFeaturePage({
    super.key,
    required this.feature,
    required this.api,
    required this.onTripChanged,
    this.embedded = false,
  });

  @override
  Widget build(BuildContext context) {
    final client = api;
    final Widget content = client == null
        ? const Center(
            child: Text('Mở ứng dụng chính để sử dụng chức năng này.'),
          )
        : switch (feature) {
            WebFeature.ai => AiFeature(client, onTripChanged),
            WebFeature.community => CommunityFeature(client, onTripChanged),
            WebFeature.business => BusinessFeature(client),
            WebFeature.registration => RegistrationFeature(client),
            WebFeature.profile => ProfileFeatures(client),
            WebFeature.notifications => NotificationsFeature(client),
            WebFeature.messages => MessagesFeature(client),
          };
    return embedded
        ? content
        : Scaffold(
            appBar: AppBar(title: Text(feature.title)),
            body: SafeArea(top: false, child: content),
          );
  }
}
