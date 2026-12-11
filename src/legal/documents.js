'use strict';
/**
 * Terms of Service / Beta Agreement text and the version labels recorded when someone agrees.
 * DRAFT written 2026-12-11 in plain English. It has NOT been reviewed by a lawyer: have an attorney review
 * it, then change the version labels below (a new label means people are asked again on their next sign-up
 * and the record shows which text each person agreed to).
 */

const TERMS_VERSION = 'terms-2026-12-11-draft1';
const PRIVACY_VERSION = 'privacy-2026-12-11-draft1';
const PRIVACY_CONTACT = 'strategichonesty@gmail.com';

const TERMS_SECTIONS = [
  ['Who we are', 'Let\'s Go Somewhere is a free travel planning helper run by Gopu Shrestha, an individual in Minnesota, United States ("we"). These terms are the agreement between you and us for the beta.'],
  ['Who may use it', 'You must be 18 or older. The site is not for children. By joining you confirm that you are at least 18 and that the information you give us is true.'],
  ['What the site does and does not do', 'We help you compare trip ideas using public information, estimates and links to other websites. We are not a travel agent, tour operator, airline, hotel, cruise line or insurer. We do not take bookings or payments. When you book, you book directly with that company and their terms apply.'],
  ['Prices and information are estimates', 'Prices, drive times, weather, availability and other facts on the site are estimates or planning guides. They can be wrong, out of date or incomplete, and they are not quotes or promises. A "planning range" is a rough guide only. Always check the price, dates, rules and availability with the company before you book or travel.'],
  ['AI-assisted planning', 'Parts of the site use artificial intelligence to understand your request and write suggestions. AI can make mistakes. Please check anything important yourself.'],
  ['Links and partners', 'Some links go to partner sites and we may earn a small commission at no extra cost to you. Commissions do not change how options are ranked. We do not control other websites and are not responsible for them.'],
  ['This is a beta', 'The site is a free test version. It is provided "as is" and "as available", may change, break or be switched off at any time, and your data could be lost. Do not rely on it as your only copy of anything important.'],
  ['Your content and your account', 'You keep ownership of what you type. You give us permission to store and process it to run the site for you, as described in the Privacy Policy. Keep your password and personal sign-in link private. Please do not type phone numbers, passport numbers, payment card numbers, health details or other sensitive information into the site. Do not misuse the site, try to break or overload it, or use it to harm others.'],
  ['Ending your use', 'You can delete your account and data at any time from My account. We may pause or remove access if the rules are broken or to protect the site, or when the beta ends.'],
  ['No warranty and limit of liability', 'To the fullest extent the law allows, we make no promises about the site, and we are not liable for losses from using it, including costs from a trip you planned, a price that changed, a booking made with another company, or lost data. Nothing in these terms limits any right you have that cannot be limited by law.'],
  ['Changes', 'We may update these terms. When we do, the version label changes and we will ask you to agree again where the law or the change requires it.'],
  ['Governing law', 'These terms are governed by the laws of the State of Minnesota, United States, without regard to its conflict-of-law rules.'],
  ['Contact', `Questions about these terms or your privacy: ${PRIVACY_CONTACT}.`],
];

module.exports = { TERMS_VERSION, PRIVACY_VERSION, PRIVACY_CONTACT, TERMS_SECTIONS };
