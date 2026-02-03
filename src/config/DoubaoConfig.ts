export const DOUBAO_CONFIG = {
    APPID: 'YOUR_APPID',
    ACCESS_TOKEN: 'YOUR_ACCESS_TOKEN',
    UID: 'user_001',
    // ASR Configurations
    ASR_RESOURCE_ID: 'volc.bigasr.sauc.duration',
    ASR_WS_URL: 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel',
    // TTS Configurations
    // Downgrade to V1 Binary Unidirectional as requested by user
    TTS_WS_URL: 'wss://openspeech.bytedance.com/api/v1/tts/ws_binary', 
    TTS_RESOURCE_ID: 'volc.service_type.10029', // 豆包语音合成模型1.0 字符版 (Compatible with V1?)
    // Note: V1 usually supports standard voices. If big model fails on V1, we might need standard voice ID.
    // But user specifically asked for V1 URL with big model voice context.
    TTS_CLUSTER: 'volcano_tts', 
    TTS_VOICE_TYPE: 'zh_female_roumeinvyou_emo_v2_mars_bigtts', // 柔美女友
    // Other common big model voices: zh_female_shentong_bigtts (神通), zh_male_chunhou_bigtts (醇厚)
};
