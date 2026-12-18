/* Where Guava Studio lives, for a fresh installation.
 *
 * Fill this in once, before the app is built for your firm, and nobody has to paste anything: the
 * Studio panel shows these places, people sign in with the Guava PDF licence they already have, and
 * the rooms appear. Each server also says which others it knows (its --peers), so adding a place
 * later reaches everyone without a new build.
 *
 *   servers      the places to offer, in the order they should be shown
 *   registryUrl  optional: a web address of a JSON file {"servers": [...]} of the same shape, so the
 *                list can be changed without touching the app at all */
// (a config already put in place - by a firm's own build, or by whatever is hosting the app - is
//  left alone, so this file never undoes it)
window.GP_STUDIO_CONFIG = window.GP_STUDIO_CONFIG || {
  servers: [
    // { name: 'US (Austin)',      base: 'https://studio.a2zmillwork.com',    region: 'United States' },
    // { name: 'Canada (Windsor)', base: 'https://studio-ca.a2zmillwork.com', region: 'Canada' },
    // { name: 'India',            base: 'https://studio-in.a2zmillwork.com', region: 'India' },
  ],
  registryUrl: '',
};
