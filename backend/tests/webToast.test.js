import test from 'node:test';
import assert from 'node:assert/strict';
import { dismissToast, toast, toastStore } from '../../frontend/src/services/toast.js';

test('Web popups dismiss independently and repeated feedback refreshes its timer', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const types = () => toastStore.getSnapshot().map(item => item.type);
    const copied = toast.success('Link copied.');
    t.mock.timers.tick(3000);
    const failed = toast.error('Could not save.');
    assert.equal(toast.success('Link copied.'), copied);
    assert.deepEqual(types(), ['success', 'error']);
    t.mock.timers.tick(5200);
    assert.deepEqual(types(), ['error']);
    dismissToast(failed);
    assert.deepEqual(types(), []);
});
