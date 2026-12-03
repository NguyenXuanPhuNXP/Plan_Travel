import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:plantravel_mobile/api_client.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:plantravel_mobile/brand_logo.dart';
import 'package:plantravel_mobile/main.dart';
import 'package:plantravel_mobile/web_feature_page.dart';

void main() {
  for (final brightness in Brightness.values) {
    testWidgets(
      'Connected sections fit narrow screens with large text: $brightness',
      (tester) async {
        tester.view.physicalSize = const Size(320, 800);
        tester.view.devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = 1.5;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
        final api = ApiClient(
          base: 'https://test.example/api',
          client: MockClient((request) async {
            final response = switch (request.url.path) {
              '/api/community' => {
                'posts': [
                  {
                    'id': '1',
                    'title': 'Chuyến đi thật từ API',
                    'destination': 'Hà Nội',
                    'commentCount': 0,
                    'ratingCount': 0,
                  },
                ],
                'nextCursor': null,
              },
              '/api/business/mine' => {'applications': []},
              '/api/friends/notifications' => {
                'notifications': [],
                'friendRequests': [],
              },
              '/api/auth/me' => {
                'id': '1',
                'fullName': 'Người dùng có họ tên rất dài',
                'email': 'traveler@example.com',
              },
              _ => [],
            };
            return http.Response(
              jsonEncode(response),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }),
        );
        addTearDown(api.dispose);
        for (final feature in WebFeature.values) {
          await tester.pumpWidget(
            MaterialApp(
              theme: travelTheme(brightness),
              home: WebFeaturePage(
                key: ValueKey(feature),
                feature: feature,
                api: api,
                onTripChanged: () async {},
              ),
            ),
          );
          await tester.pumpAndSettle();
          if (feature == WebFeature.community) {
            expect(find.text('Chuyến đi thật từ API'), findsOneWidget);
          }
          for (var i = 0; i < 3; i++) {
            await tester.drag(find.byType(ListView), const Offset(0, -500));
            await tester.pumpAndSettle();
          }
          expect(tester.takeException(), isNull, reason: feature.title);
        }
        await tester.pumpWidget(
          MaterialApp(
            theme: travelTheme(brightness),
            home: const Scaffold(
              body: Center(child: SizedBox(width: 120, child: BrandLogo())),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
    );
  }
}
