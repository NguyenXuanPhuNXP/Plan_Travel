import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:plantravel_mobile/api_client.dart';
import 'package:plantravel_mobile/main.dart';

void main() {
  for (final brightness in Brightness.values) {
    testWidgets(
      'Figma navigation, saved place and day confirmation: $brightness',
      (tester) async {
        tester.view.physicalSize = const Size(320, 800);
        tester.view.devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = 1.5;
        tester.platformDispatcher.platformBrightnessTestValue = brightness;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        FlutterSecureStorage.setMockInitialValues({});
        const museum = {
          'id': '7',
          'name': 'Bảo tàng Điêu khắc Chăm',
          'city': 'Đà Nẵng',
        };
        const trip = {
          'id': '1',
          'name': 'Chuyến Đà Nẵng',
          'destination': 'Đà Nẵng',
          'startDate': '2026-07-18',
          'endDate': '2026-07-20',
          'totalDays': 3,
          'canEdit': true,
        };
        final saved = <Json>[];
        final added = <Json>[];
        final api = ApiClient(
          base: 'https://api.example.test/api',
          client: MockClient((request) async {
            if (request.url.path == '/api/locations/7/save') saved.add(museum);
            if (request.url.path == '/api/itineraries/1/items') {
              added.add(jsonDecode(request.body) as Json);
            }
            final response = switch (request.url.path) {
              '/api/itineraries/summary' => {
                'items': [trip],
              },
              '/api/itineraries/1' => {
                ...trip,
                'items': [
                  {'day': 1, 'name': 'Bãi biển Mỹ Khê'},
                  {'day': 2, 'name': 'Ngũ Hành Sơn'},
                ],
              },
              '/api/weather' => {'temp': '28°C', 'condition': 'Có nắng'},
              '/api/locations' => [museum],
              '/api/locations/saved' => saved,
              _ => {},
            };
            return http.Response(
              jsonEncode(response),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }),
        );
        addTearDown(api.dispose);
        await api.acceptSession({
          'token': 'token',
          'refreshToken': 'refresh',
          'user': {
            'id': 1,
            'fullName': 'Tên người dùng rất dài để kiểm tra bố cục',
            'email': 'traveler@example.com',
          },
        });
        await tester.pumpWidget(PlanTravelApp(api: api));
        await tester.pumpAndSettle();
        expect(find.text('Chạm Đà Nẵng'), findsOneWidget);
        final museumTitle = find.text('Bảo tàng Điêu khắc Chăm');
        await tester.scrollUntilVisible(
          museumTitle,
          150,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();
        await tester.tap(museumTitle.hitTestable());
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Lưu địa điểm'));
        await tester.pumpAndSettle();
        expect(find.byTooltip('Bỏ lưu địa điểm'), findsOneWidget);

        await tester.tap(find.text('Thêm vào chuyến đi'));
        await tester.pumpAndSettle();
        final confirm = find.widgetWithText(FilledButton, 'Xác nhận');
        expect(tester.widget<FilledButton>(confirm).onPressed, isNull);
        await tester.tap(find.text('Ngày 3'));
        await tester.pumpAndSettle();
        await tester.ensureVisible(confirm);
        await tester.tap(confirm);
        await tester.pumpAndSettle();
        expect(added.single, {
          'locationId': '7',
          'day': 3,
          'confirmedPlace': true,
        });
        await tester.tap(find.byTooltip('Quay lại'));
        await tester.pumpAndSettle();

        await tester.tap(
          find.widgetWithText(NavigationDestination, 'Chuyến đi'),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Ngày 2'));
        await tester.pumpAndSettle();
        expect(find.text('Ngũ Hành Sơn'), findsOneWidget);
        expect(find.text('Bãi biển Mỹ Khê'), findsNothing);
        await tester.tap(find.widgetWithText(NavigationDestination, 'Hồ sơ'));
        await tester.pumpAndSettle();
        expect(find.text('traveler@example.com'), findsOneWidget);
        await tester.scrollUntilVisible(
          museumTitle,
          150,
          scrollable: find.byType(Scrollable).first,
        );
        expect(museumTitle, findsOneWidget);
        await tester.tap(
          find.widgetWithText(NavigationDestination, 'Chuyến đi'),
        );
        await tester.pumpAndSettle();
        expect(find.text('Ngũ Hành Sơn'), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
}
