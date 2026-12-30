'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const {
  consumeDailyQuota,
  callGrokScanner,
  createHandler,
} = require('./lib/scanner');

if (!admin.apps.length) {
  admin.initializeApp();
}

const XAI_API_KEY = defineSecret('XAI_API_KEY');

const handler = createHandler({
  verifyIdToken: (token) => admin.auth().verifyIdToken(token),
  consumeQuota: (uid) =>
    consumeDailyQuota(admin.firestore(), uid, {
      timestamp: () => admin.firestore.FieldValue.serverTimestamp(),
    }),
  scanImage: callGrokScanner,
  getApiKey: () => XAI_API_KEY.value(),
});

exports.scanRecipePhoto = onRequest(
  {
    region: 'us-central1',
    secrets: [XAI_API_KEY],
    maxInstances: 5,
    timeoutSeconds: 60,
    memory: '256MiB',
    cors: false,
  },
  handler
);
