import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:lead_management_crm_mobile/main.dart';

void main() {
  testWidgets('CRM app renders login screen without debug banner',
      (WidgetTester tester) async {
    await tester.pumpWidget(const LeadManagementCrmApp());

    final materialApp = tester.widget<MaterialApp>(find.byType(MaterialApp));
    expect(materialApp.debugShowCheckedModeBanner, isFalse);
    expect(find.text('Sign in to your account'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
  });
}
