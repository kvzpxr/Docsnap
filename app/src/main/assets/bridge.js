// Saves files, copies text, and syncs native UI through Android.
// In a desktop browser it falls back cleanly to browser APIs.
window.files = {
  save: async ({ filename, data }) => {
    if (!window.Android) {
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return;
    }
    const url = await new Promise((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.onerror = fail;
      reader.readAsDataURL(data);
    });
    Android.save(filename, data.type || 'application/octet-stream', url.split(',')[1]);
  },

  copy: async (text) => {
    if (window.Android && typeof Android.copy === 'function') {
      Android.copy(String(text));
      return true;
    }
    try {
      await navigator.clipboard.writeText(String(text));
      return true;
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = String(text);
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (err) {
        return false;
      }
    }
  },

  setTheme: (dark) => {
    if (window.Android && typeof Android.setDarkStatusBar === 'function') {
      try {
        Android.setDarkStatusBar(!!dark);
      } catch (e) {}
    }
  },
};

// Android back button. Returns true when the app handled it.
function appBack() {
  const dialog = document.querySelector('dialog');
  if (dialog && dialog.open) {
    dialog.close();
    return true;
  }
  const back = document.querySelector(
    'header [data-a=camClose], header [data-a=cancelCrop], header [data-a=back], header [data-a=home], header [data-a=page], .nav [data-a=home]:not(.on)',
  );
  if (back) back.click();
  return !!back;
}
