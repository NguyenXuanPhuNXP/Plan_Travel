import { askAssistant } from '../services/assistantService.js';

export async function ask(req, res) {
    const result = await askAssistant(req, req.body?.question, req.body?.context, req.body?.requestId);
    res.json(result);
}
