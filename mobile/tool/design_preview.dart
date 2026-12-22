// Isolated Figma preview. API responses are mocked and changes stay in memory.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:plantravel_mobile/api_client.dart';
import 'package:plantravel_mobile/main.dart';
import 'package:plantravel_mobile/home_view.dart';
import 'package:plantravel_mobile/plan_editor.dart';

const museum = <String, dynamic>{
  'id': '1',
  'name': 'Bảo tàng Điêu khắc Chăm',
  'district': 'Hải Châu',
  'city': 'Đà Nẵng',
  'categoryLabel': 'Văn hóa',
  'category': 'culture',
  'address': '02 Đường 2 Tháng 9',
  'openingHours': 'Mở cửa 07:30–17:00',
  'indoor': true,
  'rating': 4.5,
  'latitude': 16.0598,
  'longitude': 108.2232,
  'description': 'Khám phá những tác phẩm sa thạch và câu chuyện về nghệ thuật Chăm ngay bên sông Hàn.',
};
const beach = <String, dynamic>{
  'id': '2',
  'name': 'Bãi biển Mỹ Khê',
  'district': 'Sơn Trà',
  'city': 'Đà Nẵng',
  'categoryLabel': 'Biển',
  'category': 'beach',
  'latitude': 16.0639,
  'longitude': 108.2469,
};
const trip = <String, dynamic>{
  'id': '1',
  'name': 'Đà Nẵng 3 ngày 2 đêm',
  'destination': 'Đà Nẵng, Việt Nam',
  'startDate': '2026-07-18',
  'endDate': '2026-07-20',
  'totalDays': 3,
  'canEdit': true,
  'userId': '1',
};
final stops = <Json>[
  {
    'name': 'Bãi biển Mỹ Khê',
    'day': 1,
    'startTime': '09:00',
    'note': 'Dạo biển và uống cà phê sáng.',
  },
  {
    'name': 'Mì Quảng Bà Mua',
    'day': 1,
    'startTime': '12:30',
    'note': 'Ăn trưa trước khi về nhận phòng.',
  },
  {
    'name': 'Cầu Rồng',
    'day': 1,
    'startTime': '19:30',
    'note': 'Đi bộ dọc bờ sông Hàn.',
  },
  {
    'name': 'Ngũ Hành Sơn',
    'day': 2,
    'startTime': '08:30',
    'note': 'Mang giày dễ đi, dành khoảng 2 giờ.',
  },
  {
    'name': 'Bánh tráng cuốn thịt heo',
    'day': 2,
    'startTime': '12:00',
    'note': 'Nghỉ trưa ở trung tâm Hải Châu.',
  },
  {'name': 'Chùa Linh Ứng', 'day': 3, 'startTime': '07:30'},
  {'name': 'Bãi Bụt', 'day': 3, 'startTime': '09:00'},
];
final publicPost = {
  'id': '1',
  'title': trip['name'],
  'destination': 'Đà Nẵng',
  'author': {'id': '2', 'name': 'Mai Nguyễn'},
  'copyCount': 128,
  'averageRating': 4.8,
  'ratingCount': 26,
  'commentCount': 0,
  'content':
      'Biển Mỹ Khê, phố bên sông và một buổi chiều tìm hiểu văn hóa Chăm.',
  'plan': trip,
  'itinerary': [...stops],
  'comments': [],
};
const user = {
  'id': '1',
  'fullName': 'Mai Nguyễn',
  'email': 'mai.nguyen@example.com',
};

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final saved = <Json>[museum, beach];
  final api = ApiClient(
    base: 'https://preview.invalid/api',
    client: MockClient((request) async {
      final path = request.url.path;
      if (path.endsWith('/save')) {
        final place = path.contains('/1/') ? museum : beach;
        if (request.method == 'DELETE') {
          saved.remove(place);
        } else if (!saved.contains(place)) {
          saved.add(place);
        }
      }
      if (path == '/api/itineraries/1/items') {
        final item = jsonDecode(request.body) as Json;
        final place = item['locationId'] == '1' ? museum : beach;
        if (!stops.any(
          (stop) => stop['name'] == place['name'] && stop['day'] == item['day'],
        )) {
          stops.add({'name': place['name'], 'day': item['day']});
        }
      }
      final response = switch (path) {
        '/api/itineraries/summary' => {
          'items': [trip],
        },
        '/api/itineraries/1' => {...trip, 'items': stops},
        '/api/itineraries/1/execution' => null,
        '/api/itineraries/1/member-locations' => {'items': []},
        '/api/locations' => [museum, beach],
        '/api/locations/saved' => saved,
        '/api/weather' => {'temp': '28°C', 'condition': 'Có nắng'},
        '/api/community' => {
          'posts': [publicPost],
        },
        '/api/community/1' => publicPost,
        '/api/auth/me' => user,
        _ => {},
      };
      return http.Response(
        jsonEncode(response),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    }),
  );
  runApp(
    MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: travelTheme(Brightness.light),
      darkTheme: travelTheme(Brightness.dark),
      home: Builder(
        builder: (context) => Banner(
          message: 'B?N M?U',
          location: BannerLocation.topEnd,
          child: TravelHome(
            api: api,
            user: user,
            trips: const [trip],
            loading: false,
            hasMore: false,
            error: null,
            refresh: () async {},
            loadMore: () async {},
            logout: () async {},
            createPlan: (destination) => Navigator.push<void>(
              context,
              MaterialPageRoute(
                builder: (_) => PlanEditor(api: api, destination: destination),
              ),
            ),
            openTrip: (trip) => Navigator.push<void>(
              context,
              MaterialPageRoute(
                builder: (_) =>
                    ExecutionPage(api: api, tripId: trip['id'].toString()),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
