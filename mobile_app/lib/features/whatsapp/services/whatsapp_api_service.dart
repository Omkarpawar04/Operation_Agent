import '../../../core/services/api_client.dart';
import '../models/whatsapp_account_models.dart';
import '../models/whatsapp_chat_models.dart';

class WhatsAppApiService {
  WhatsAppApiService(this._apiClient);

  final ApiClient _apiClient;

  Future<List<WhatsAppAccountModel>> fetchAccounts() async {
    final response = await _apiClient.get('/whatsapp/accounts');
    final raw = response['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(WhatsAppAccountModel.fromJson)
        .toList();
  }

  Future<WhatsAppAccountModel> createAccount({
    required String phoneNumber,
    required String phoneNumberId,
    required String businessAccountId,
    String? displayName,
    String? accessToken,
    String? webhookVerifyToken,
  }) async {
    final body = <String, dynamic>{
      'phoneNumber': phoneNumber.trim(),
      'phoneNumberId': phoneNumberId.trim(),
      'businessAccountId': businessAccountId.trim(),
    };
    if (displayName != null && displayName.trim().isNotEmpty) {
      body['displayName'] = displayName.trim();
    }
    if (accessToken != null && accessToken.trim().isNotEmpty) {
      body['accessToken'] = accessToken.trim();
    }
    if (webhookVerifyToken != null && webhookVerifyToken.trim().isNotEmpty) {
      body['webhookVerifyToken'] = webhookVerifyToken.trim();
    }

    final response = await _apiClient.post('/whatsapp/accounts', body: body);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppAccountModel.fromJson(data);
  }

  Future<WhatsAppAccountModel> updateAccount(
    String accountId, {
    String? phoneNumber,
    String? displayName,
    String? accessToken,
    String? webhookVerifyToken,
    String? status,
  }) async {
    final body = <String, dynamic>{};
    if (phoneNumber != null && phoneNumber.trim().isNotEmpty) {
      body['phoneNumber'] = phoneNumber.trim();
    }
    if (displayName != null) {
      body['displayName'] =
          displayName.trim().isEmpty ? null : displayName.trim();
    }
    if (accessToken != null && accessToken.trim().isNotEmpty) {
      body['accessToken'] = accessToken.trim();
    }
    if (webhookVerifyToken != null && webhookVerifyToken.trim().isNotEmpty) {
      body['webhookVerifyToken'] = webhookVerifyToken.trim();
    }
    if (status != null) body['status'] = status;

    final response =
        await _apiClient.patch('/whatsapp/accounts/$accountId', body: body);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppAccountModel.fromJson(data);
  }

  Future<WhatsAppAccountModel> verifyAccount(String accountId) async {
    final response =
        await _apiClient.post('/whatsapp/accounts/$accountId/verify');
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final accountJson =
        data['account'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppAccountModel.fromJson(accountJson);
  }

  Future<void> deleteAccount(String accountId) async {
    await _apiClient.delete('/whatsapp/accounts/$accountId');
  }

  Future<List<WhatsAppConversationModel>> fetchConversations({
    String? scope,
    String? search,
    String? leadId,
    String? status,
    bool unreadOnly = false,
    int page = 1,
    int limit = 30,
  }) async {
    final query = <String, String>{
      'page': page.toString(),
      'limit': limit.toString(),
    };
    if (scope != null && scope.isNotEmpty) {
      query['scope'] = scope;
    }
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }
    if (leadId != null && leadId.isNotEmpty) {
      query['leadId'] = leadId;
    }
    if (status != null && status.isNotEmpty) {
      query['status'] = status;
    }
    if (unreadOnly) {
      query['unreadOnly'] = 'true';
    }

    final response =
        await _apiClient.get('/whatsapp/conversations', queryParameters: query);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['conversations'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(WhatsAppConversationModel.fromJson)
        .toList();
  }

  Future<WhatsAppConversationModel> createOrGetConversation({
    required String leadId,
    String? whatsappAccountId,
  }) async {
    final body = <String, dynamic>{'leadId': leadId};
    if (whatsappAccountId != null && whatsappAccountId.isNotEmpty) {
      body['whatsappAccountId'] = whatsappAccountId;
    }

    final response =
        await _apiClient.post('/whatsapp/conversations', body: body);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppConversationModel.fromJson(data);
  }

  Future<List<WhatsAppMessageModel>> fetchMessages(
    String conversationId, {
    int page = 1,
    int limit = 50,
  }) async {
    final response = await _apiClient.get(
      '/whatsapp/conversations/$conversationId/messages',
      queryParameters: {
        'page': page.toString(),
        'limit': limit.toString(),
      },
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['messages'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(WhatsAppMessageModel.fromJson)
        .toList();
  }

  Future<WhatsAppMessageModel> sendTextMessage({
    required String conversationId,
    required String content,
    required String clientMessageId,
  }) async {
    final response = await _apiClient.post(
      '/whatsapp/conversations/$conversationId/messages',
      body: {
        'type': 'TEXT',
        'content': content.trim(),
        'clientMessageId': clientMessageId,
      },
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppMessageModel.fromJson(data);
  }

  Future<WhatsAppMessageModel> sendTemplateMessage({
    required String conversationId,
    required String templateId,
    required List<String> parameters,
    required String clientMessageId,
  }) async {
    final response = await _apiClient.post(
      '/whatsapp/conversations/$conversationId/template',
      body: {
        'templateId': templateId,
        'parameters': parameters,
        'clientMessageId': clientMessageId,
      },
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppMessageModel.fromJson(data);
  }

  Future<List<WhatsAppTemplateModel>> fetchApprovedTemplates({
    String? whatsappAccountId,
  }) async {
    final query = <String, String>{
      'approvalStatus': 'APPROVED',
      'limit': '50',
    };
    if (whatsappAccountId != null && whatsappAccountId.isNotEmpty) {
      query['whatsappAccountId'] = whatsappAccountId;
    }
    final response =
        await _apiClient.get('/whatsapp/templates', queryParameters: query);
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    final raw = data['templates'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(WhatsAppTemplateModel.fromJson)
        .toList();
  }

  Future<WhatsAppConversationModel> markConversationAsRead(
    String conversationId,
  ) async {
    final response =
        await _apiClient.post('/whatsapp/conversations/$conversationId/read');
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppConversationModel.fromJson(data);
  }

  Future<WhatsAppConversationModel> assignConversation(
    String conversationId,
    String? assignedToId,
  ) async {
    final response = await _apiClient.patch(
      '/whatsapp/conversations/$conversationId/assign',
      body: {'assignedToId': assignedToId},
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppConversationModel.fromJson(data);
  }

  Future<WhatsAppConversationModel> updateConversationStatus(
    String conversationId,
    String status,
  ) async {
    final response = await _apiClient.patch(
      '/whatsapp/conversations/$conversationId/status',
      body: {'status': status},
    );
    final data =
        response['data'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return WhatsAppConversationModel.fromJson(data);
  }
}
