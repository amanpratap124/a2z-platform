/* The company's app registrations with the cloud storage services (see README, "Cloud storage").
 * Fill these in once, before building, so everyone can connect their accounts without entering
 * anything; or enter them in File > Cloud accounts > App setup on each computer.
 * A client secret here is not a real secret (anyone can read it from the app), which is how these
 * services treat desktop apps; Dropbox and Microsoft need none. */
window.GP = window.GP || {};
window.GP.cloudConfig = {
  dropbox: { id: '' },
  gdrive: { id: '', secret: '' },
  onedrive: { id: '' },
  box: { id: '', secret: '' },
};
