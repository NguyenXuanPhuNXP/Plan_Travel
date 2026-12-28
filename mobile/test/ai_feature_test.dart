import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:plantravel_mobile/ai_feature.dart';
import 'package:plantravel_mobile/api_client.dart';

void main() {
  testWidgets('AI plan keeps a real location ID and time when saved', (
    tester,
  ) async {
    Json? generatedInput, savedInput;
    final api = ApiClient(
      base: 'https://test.example/api',
      client: MockClient((request) async {
        final body = jsonDecode(request.body) as Json;
        if (request.url.path.endsWith('/auto-plan')) {
          generatedInput = body;
          return http.Response(
            jsonEncode({
              'planName': 'Hanoi plan',
              'days': [
                {
                  'dayNumber': 1,
                  'items': [
                    {
                      'locationId': '17',
                      'locationName': 'Museum',
                      'startTime': '08:30',
                      'endTime': '09:30',
                    },
                  ],
                },
              ],
            }),
            200,
          );
        }
        expect(request.url.path, '/api/itineraries');
        savedInput = body;
        return http.Response('{"id":"92"}', 201);
      }),
    );
    addTearDown(api.dispose);
    var reloads = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AiFeature(api, () async {
            reloads++;
          }),
        ),
      ),
    );
    await tester.enterText(find.byType(TextFormField).first, 'Hanoi');
    final date = find.text('Chọn ngày khởi hành');
    await tester.scrollUntilVisible(
      date,
      250,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.tap(date);
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    final generate = find.text('Tạo lịch trình');
    await tester.ensureVisible(generate);
    await tester.tap(generate);
    await tester.pumpAndSettle();
    final save = find.text('Lưu lịch trình');
    await tester.scrollUntilVisible(
      save,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(save);
    await tester.pumpAndSettle();
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(generatedInput?['region'], 'Hanoi');
    expect(savedInput?['tripDate'], generatedInput?['startDate']);
    final item = (savedInput!['items'] as List).single as Json;
    expect(item['locationId'], '17');
    expect(DateTime.parse(item['startTime'] as String).toLocal().minute, 30);
    expect(reloads, 1);
  });
}
