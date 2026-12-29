"""The format-3 email's HTML frame: a port of the website's `message-email.js` (C6).

The layout is code; every word comes from the message pack. The frame, its colours,
sizes and accessibility rules are the website's (chunk 31 plan §6.6): lang and dir on
<html> and on the body's first children, a hidden preview line, presentation tables,
one h1, section titles h2, nothing under 15px, the main button full width on phones.
The output equals `HV_MSG.email(kind, lang, values, { state })` for the same parts and
values (the parity run compares the two).

A pack with `look` (rc.3) dresses the same frame in the website's own colours, letters and corners:
`own` below. It also has a line under the name, an edge round the card, 24px between its blocks and a larger mark,
and says every ground twice (`bgcolor`), for Outlook. Without `look` nothing changes.
"""
from collections.abc import Mapping

DEFAULT = {
    'colours': {'page': '#F5EFE6', 'card': '#FFFCF7', 'facts': '#F5EFE6', 'ink': '#2F2622', 'ink2': '#5A4C45',
                'ink3': '#6E5F56', 'link': '#2F2622', 'underline': '#8F4836', 'button': '#8F4836', 'line': '#A88655'},
    'corners': {'card': '20px', 'facts': '16px', 'button': '999px'},
    'text': "Mukta,'Noto Sans Devanagari','Nirmala UI','Kohinoor Devanagari','Segoe UI',Arial,sans-serif",
    'titles': "'Tiro Devanagari Hindi',Georgia,'Noto Serif Devanagari',serif",
    'fonts': 'https://fonts.googleapis.com/css2?family=Mukta:wght@400;500;600&family=Tiro+Devanagari+Hindi&display=swap'}
MARK_PATH = '/assets/mail/mark-96.png'
TABLE = ' role="presentation" cellpadding="0" cellspacing="0" border="0"'
PAD = '&#8199;&#847; ' * 40


def esc(value) -> str:
    return ('' if value is None else str(value)).replace('&', '&amp;').replace('<', '&lt;').replace(
        '>', '&gt;').replace('"', '&quot;')


def dressed(look: Mapping | None) -> dict:
    """The frame's values: `DEFAULT`, or the pack's `look` (`message_pack.parse` has checked it)."""
    if look is None:
        return DEFAULT
    colours = dict(look['colours'])
    return {'colours': colours | {'link': colours['button'], 'underline': colours['line']},
            'corners': {name: str(size) + 'px' for name, size in look['corners'].items()},
            'text': look['text'], 'titles': look['titles'], 'fonts': esc(look['fonts'])}


def email_html(*, language: str, brand: str, site: str, parts: Mapping, values: Mapping, state: Mapping,
               links: Mapping, fill, look: Mapping | None = None) -> str:
    """parts: subject, preview, heading, lead, facts, button, after, links, attach, sections, foot (items as
    the pack's `items`; absent parts as '' or []); values: already prepped for the email; fill: message_pack.fill."""
    # Chunk 04 (B1): Hinglish (`hi-Latn`) is Latin text with its own links; only Devanagari gets the taller lines.
    lang = language if language in ('en', 'hi', 'hi-Latn') else 'hi'
    lh = '1.7' if lang == 'hi' else '1.6'
    own = look is not None
    mark = '64' if own else '40'
    dress = dressed(look)
    COL, corner = dress['colours'], dress['corners']
    BODY = 'font-family:' + dress['text'] + ';'
    HEAD = 'font-family:' + dress['titles'] + ';font-weight:400;'

    def ground(name):
        return ' bgcolor="' + COL[name] + '"' if own else ''

    def f(t):
        return esc(fill(t, values, state))

    def plain(t):
        return fill(t, values, state)

    def href(u):
        return esc(fill(links[u][lang], values, {}))

    ln = ' lang="' + lang + '" dir="ltr"'
    p16 = BODY + 'margin:0;font-size:16px;line-height:' + lh + ';color:' + COL['ink'] + ';'

    rows = []
    for x in parts.get('facts') or []:
        style = ('font-size:20px;font-weight:600;letter-spacing:.04em;font-variant-numeric:tabular-nums;'
                 if x['num'] else 'font-size:17px;')
        rows.append('<tr><td class="fk" style="' + BODY + 'width:38%;padding:8px 16px 8px 0;font-size:15px;'
                    'line-height:1.45;color:' + COL['ink3'] + ';vertical-align:top;">' + f(x['k']) + '</td>'
                    '<td class="fv" style="' + BODY + 'padding:8px 0;' + style + 'line-height:1.5;color:' + COL['ink']
                    + ';vertical-align:top;">' + f(x['v']) + '</td></tr>')
    facts = ''.join(rows)
    facts_box = ('<table' + TABLE + ' width="100%"' + ground('facts') + ' style="' + ('margin:24px 0 0;' if own else '')
                 + 'background:' + COL['facts'] + ';border-radius:' + corner['facts'] + ';"><tr>'
                 '<td style="padding:12px 20px;"><table' + TABLE + ' width="100%">' + facts + '</table></td></tr></table>'
                 if facts else '')

    button = parts.get('button')
    if button:
        btn = ('<table' + TABLE + ' class="btn" style="margin:24px 0 ' + ('0' if own else '10px')
               + ';"><tr><td align="center"' + ground('button') + ' style="border-radius:' + corner['button']
               + ';background:' + COL['button'] + ';' + ('mso-padding-alt:14px 28px;' if own else '')
               + '"><a href="' + href(button['u'])
               + '" style="' + BODY + 'display:inline-block;padding:14px 28px;font-size:17px;line-height:1.3;'
               'font-weight:' + ('700' if own else '600') + ';color:#FFFFFF;text-decoration:none;border-radius:'
               + corner['button'] + ';">' + f(button['t']) + '</a></td></tr></table>')
    elif own:
        btn = ''
    else:
        btn = '<div style="height:24px;line-height:24px;font-size:0;">&nbsp;</div>'
    after = parts.get('after') or ''
    below = '24px 0 0' if own else '0 0 14px'
    after = ('<p style="' + BODY + 'margin:' + below + ';font-size:16px;line-height:' + lh + ';color:' + COL['ink2']
             + ';">' + f(after) + '</p>' if after else '')
    anchors = ['<a href="' + href(x['u']) + '" style="' + BODY + 'color:' + COL['link'] + ';font-size:16px;'
               'font-weight:' + ('600' if own else '500') + ';text-decoration:underline;text-decoration-color:'
               + COL['underline'] + ';text-decoration-thickness:2px;text-underline-offset:4px;">' + f(x['t']) + '</a>'
               for x in parts.get('links') or []]
    link_row = ('<span aria-hidden="true" style="color:' + COL['line'] + ';padding:0 10px;">&middot;</span>').join(anchors)
    link_row = ('<p style="' + BODY + 'margin:' + below + ';font-size:16px;line-height:' + lh + ';">' + link_row + '</p>'
                if link_row else '')
    attach = parts.get('attach') or ''
    attach = ('<p style="' + BODY + 'margin:' + ('24px 0 0' if own else '0') + ';font-size:15px;line-height:1.55;color:'
              + COL['ink2'] + ';">' + f(attach) + '</p>' if attach else '')

    sections = []
    for s in parts.get('sections') or []:
        # A text may be several lines of one paragraph (a visitor's message, `contact_messages.own_look`).
        inner = ''.join('<p style="' + p16 + 'margin-top:8px;">' + (f(t) if isinstance(t, str) else '<br>'.join(f(line) for line in t))
                        + '</p>' for t in s['t'])
        if s['l']:
            inner += ('<ul style="margin:8px 0 0;padding:0 0 0 22px;">'
                      + ''.join('<li style="' + p16 + 'margin-bottom:6px;">' + f(t) + '</li>' for t in s['l']) + '</ul>')
        sections.append('<tr><td style="padding:28px 0 0;"><h2 style="' + HEAD + 'margin:0;font-size:20px;'
                        'line-height:1.35;color:' + COL['ink'] + ';">' + f(s['h']) + '</h2>' + inner + '</td></tr>')
    secs = '<table' + TABLE + ' width="100%">' + ''.join(sections) + '</table>' if sections else ''

    foot = ''.join('<p style="' + BODY + 'margin:0 0 10px;font-size:15px;line-height:1.55;color:' + COL['ink2']
                   + ';">' + f(t) + '</p>' for t in parts.get('foot') or [])

    css = ('@media (max-width:600px){.card{padding:24px 18px!important'
           + ('' if own else ';border-radius:16px!important') + '}'
           '.h1{font-size:24px!important}.btn{width:100%!important}.btn a{display:block!important;'
           'text-align:center!important}}@media (max-width:400px){.fk,.fv{display:block!important;'
           'width:auto!important}.fk{padding:10px 0 0!important}.fv{padding:2px 0 8px!important}}')
    lead = parts.get('lead') or ''
    return ('<!doctype html><html' + ln + '><head><meta charset="utf-8"><meta name="viewport" '
            'content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">'
            '<meta name="supported-color-schemes" content="light"><meta name="x-apple-disable-message-reformatting">'
            '<title>' + esc(plain(parts['subject'])) + '</title><link href="' + dress['fonts'] + '" rel="stylesheet"><style>'
            + css + '</style></head><body style="margin:0;padding:0;background:' + COL['page']
            + ';-webkit-text-size-adjust:100%;"><div' + ln + ' style="display:none;max-height:0;max-width:0;'
            'overflow:hidden;opacity:0;mso-hide:all;">' + esc(plain(parts['preview'])) + PAD + '</div><div' + ln
            + ' role="article" aria-roledescription="email" aria-label="' + esc(plain(parts['subject']))
            + '" style="background:' + COL['page'] + ';"><table' + TABLE + ' width="100%"' + ground('page') + ' style="background:'
            + COL['page'] + ';"><tr><td align="center" style="padding:24px 12px 32px;"><table' + TABLE
            + ' width="100%" style="max-width:600px;"><tr><td style="padding:0 4px 1'
            + ('4px;border-bottom:1px solid ' + COL['line'] if own else '6px') + ';"><table' + TABLE
            + '><tr><td style="vertical-align:middle;padding-right:10px;"><img src="' + esc(site + MARK_PATH)
            + '" width="' + mark + '" height="' + mark + '" alt="" style="display:block;border:0;width:' + mark
            + 'px;height:' + mark + 'px;"></td>'
            '<td style="' + HEAD + 'vertical-align:middle;font-size:20px;line-height:1.2;color:' + COL['ink'] + ';">'
            + esc(brand) + '</td></tr></table></td></tr>'
            + ('<tr><td height="24" style="height:24px;line-height:24px;font-size:0;">&nbsp;</td></tr>' if own else '')
            + '<tr><td class="card"' + ground('card') + ' style="background:' + COL['card']
            + (';border:1px solid ' + COL['edge'] if own else '') + ';border-radius:' + corner['card']
            + ';padding:32px;word-break:break-word;overflow-wrap:anywhere;"><h1 class="h1" style="'
            + HEAD + 'margin:' + ('0' if own and not lead else '0 0 12px') + ';font-size:28px;line-height:1.3;color:'
            + COL['ink'] + ';">'
            + f(parts['heading']) + '</h1>'
            + ('<p style="' + BODY + 'margin:' + ('0' if own else '0 0 20px') + ';font-size:17px;line-height:' + lh
               + ';color:' + COL['ink'] + ';">' + f(lead) + '</p>' if lead else '')
            + facts_box + btn + after + link_row + attach + secs + '</td></tr><tr><td style="padding:24px 8px 0;'
            'word-break:break-word;overflow-wrap:anywhere;">' + foot + '</td></tr></table></td></tr></table></div>'
            '</body></html>')
