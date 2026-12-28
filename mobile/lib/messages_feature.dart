import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart';

class MessagesFeature extends StatefulWidget {
  final ApiClient api;
  const MessagesFeature(this.api, {super.key});
  @override
  State<MessagesFeature> createState() => _MessagesFeatureState();
}

class _MessagesFeatureState extends State<MessagesFeature> with FeatureRequest {
  List<Json>? direct, groups;
  bool group = false;
  String query = '';
  List<Json>? people;

  Future<void> findPeople() => run(() async {
    final search = Uri(queryParameters: {'q': query}).query;
    people = records(
      await widget.api.request('GET', '/friends/search?$search'),
    );
  });

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() => run(() async {
    final data = await Future.wait([
      widget.api.request('GET', '/chat'),
      widget.api.request('GET', '/chat/groups'),
      widget.api.request('GET', '/friends'),
    ]);
    final recent = records(data[0]);
    final ids = recent.map((item) => item['friendId'].toString()).toSet();
    direct = [
      ...recent,
      ...records(data[2]).where((item) => !ids.contains(item['id'].toString())),
    ];
    groups = records(data[1]);
  });

  @override
  Widget build(BuildContext context) {
    final results = (group ? groups ?? [] : direct ?? []).where(
      (item) => (item['friendName'] ?? item['name'])
          .toString()
          .toLowerCase()
          .contains(query),
    );
    return FeatureList(
      refresh: load,
      busy: busy,
      error: error,
      children: [
        TextField(
          decoration: const InputDecoration(
            labelText: 'Tìm cuộc trò chuyện',
            prefixIcon: Icon(Icons.search),
          ),
          onChanged: (value) => setState(() {
            query = value.trim().toLowerCase();
            people = null;
          }),
        ),
        const SizedBox(height: 12),
        SegmentedButton<bool>(
          segments: const [
            ButtonSegment(value: false, label: Text('Bạn bè')),
            ButtonSegment(value: true, label: Text('Nhóm chuyến đi')),
          ],
          selected: {group},
          onSelectionChanged: (values) => setState(() => group = values.single),
        ),
        if (!group && query.isNotEmpty)
          TextButton(
            onPressed: busy ? null : findPeople,
            child: const Text('Tìm người dùng để kết bạn'),
          ),
        if (!group && people?.isEmpty == true)
          const ListTile(title: Text('Không tìm thấy người dùng.')),
        if (!group)
          for (final person in people ?? <Json>[])
            ListTile(
              title: Text(person['name'].toString()),
              trailing:
                  person['requestStatus'] == 'pending' ||
                      person['isFriend'] == true
                  ? Text(person['isFriend'] == true ? 'Đã kết bạn' : 'Đang chờ')
                  : TextButton(
                      onPressed: busy
                          ? null
                          : () => run(() async {
                              await widget.api.request(
                                'POST',
                                '/friends/request',
                                body: {'userId': person['id']},
                              );
                              person['requestStatus'] = 'pending';
                              feedback('Đã gửi lời mời kết bạn.');
                            }),
                      child: const Text('Kết bạn'),
                    ),
            ),
        if (direct != null && results.isEmpty)
          const Padding(
            padding: EdgeInsets.only(top: 20),
            child: Text('Không tìm thấy cuộc trò chuyện.'),
          ),
        for (final item in results)
          ListTile(
            leading: Icon(group ? Icons.groups_outlined : Icons.person_outline),
            title: Text((item['friendName'] ?? item['name']).toString()),
            subtitle: Text(
              (item['lastMessage'] ?? 'Bắt đầu trò chuyện').toString(),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              final path = group
                  ? '/chat/group/${item['id']}'
                  : '/chat/${item['friendId'] ?? item['id']}';
              await Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => Conversation(
                    api: widget.api,
                    name: (item['friendName'] ?? item['name']).toString(),
                    path: path,
                    direct: !group,
                  ),
                ),
              );
              if (mounted) await load();
            },
          ),
      ],
    );
  }
}

class Conversation extends StatefulWidget {
  final ApiClient api;
  final String name, path;
  final bool direct;
  const Conversation({
    super.key,
    required this.api,
    required this.name,
    required this.path,
    required this.direct,
  });
  @override
  State<Conversation> createState() => _ConversationState();
}

class _ConversationState extends State<Conversation> with FeatureRequest {
  final input = TextEditingController();
  List<Json> messages = [];
  String? cursor;
  bool loaded = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  Future<void> fetch({bool more = false}) async {
    final path = '${widget.path}/messages';
    final data = await widget.api.request(
      'GET',
      more ? '$path?cursor=$cursor' : path,
    ) as Json;
    final page = records(data['items']);
    messages = more ? [...page, ...messages] : page;
    cursor = data['nextCursor'] as String?;
    loaded = true;
    if (widget.direct && !more) {
      await widget.api.request('POST', '${widget.path}/read');
    }
  }

  Future<void> load() => run(fetch);

  void send() {
    final content = input.text.trim();
    if (content.isEmpty) return;
    run(() async {
      final sent = await widget.api.request(
        'POST',
        widget.path,
        body: {'content': content},
      ) as Json;
      if (!mounted) return;
      messages = [...messages, sent];
      input.clear();
    });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(widget.name),
      actions: [
        IconButton(
          onPressed: busy ? null : load,
          tooltip: 'Tải tin mới',
          icon: const Icon(Icons.refresh),
        ),
      ],
    ),
    body: Column(
      children: [
        Expanded(
          child: FeatureList(
            refresh: load,
            busy: busy,
            error: error,
            children: [
              if (cursor != null)
                TextButton(
                  onPressed: busy ? null : () => run(() => fetch(more: true)),
                  child: const Text('Xem tin cũ hơn'),
                ),
              if (loaded && messages.isEmpty) const Text('Chưa có tin nhắn.'),
              for (final message in messages)
                ListTile(
                  title: Text(
                    message['senderId'].toString() ==
                            widget.api.user?['id'].toString()
                        ? 'Bạn'
                        : (message['senderName'] ?? widget.name).toString(),
                  ),
                  subtitle: SelectableText(message['content'].toString()),
                ),
            ],
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: input,
                    enabled: !busy,
                    maxLength: 2000,
                    decoration: const InputDecoration(hintText: 'Tin nhắn'),
                  ),
                ),
                IconButton(
                  onPressed: busy ? null : send,
                  tooltip: 'Gửi tin nhắn',
                  icon: const Icon(Icons.send_rounded),
                ),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}
