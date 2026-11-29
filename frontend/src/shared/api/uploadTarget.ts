/**
 * What a PUT to a signed upload URL carries besides the headers the API returned. The local storage driver's URL is on our own
 * origin and sits behind the CSRF check (cookie + `x-requested-with`). A Cloud Storage URL is another origin: the signature is the
 * whole credential, and cookies or an unlisted header would make the browser's CORS check fail.
 */
export function ownOriginOnly(xhr: XMLHttpRequest, url: string): void {
  if (new URL(url, window.location.href).origin !== window.location.origin) return;
  xhr.withCredentials = true;
  xhr.setRequestHeader('x-requested-with', 'lms');
}
