'use strict';
'require view';
'require uci';
'require rpc';
'require ui';
'require dom';
'require fs';

// A switch can take longer than the default 20 seconds
L.env.rpctimeout = 60;

const callApply = rpc.declare({
	object: 'luci.wg-endpoints',
	method: 'apply',
	params: [ 'iface', 'peer' ],
	expect: {}
});

const callGetTransfer = rpc.declare({
	object: 'luci.wg-endpoints',
	method: 'get_transfer',
	params: [ 'iface' ],
	expect: {}
});

const callGetPublicIp = rpc.declare({
	object: 'luci.wg-endpoints',
	method: 'get_public_ip',
	params: [ 'iface' ],
	expect: {}
});

const callAddPeer = rpc.declare({
	object: 'luci.wg-endpoints',
	method: 'add_peer',
	params: [ 'iface', 'desc', 'host', 'pubkey', 'port' ],
	expect: {}
});

const callRemovePeer = rpc.declare({
	object: 'luci.wg-endpoints',
	method: 'remove_peer',
	params: [ 'peer' ],
	expect: {}
});

// Colors of the LuCI theme, with a fallback for themes without them
const BLUE  = 'var(--primary-color-high, #1976d2)';
const GREEN = 'var(--success-color-high, #46b450)';
const RED   = 'var(--error-color-high, #dc3232)';

return view.extend({

	load: function() {
		return Promise.all([
			fs.lines('/etc/wg-endpoints.last'),
			uci.load('network').then(L.bind(function() {
				return Promise.all(this.getWgInterfaces().map(function(iface) {
					return L.resolveDefault(callGetTransfer(iface.name), {});
				}));
			}, this))
		]);
	},

	getWgInterfaces: function() {
		const ifaces = [];
		uci.sections('network', 'interface', function(s) {
			if (s.proto !== 'wireguard') return;
			const peers = [];
			uci.sections('network', 'wireguard_' + s['.name'], function(p) {
				peers.push({
					name:     p['.name'],
					desc:     p.description   || p['.name'],
					host:     p.endpoint_host || '',
					port:     p.endpoint_port || '51820',
					pubkey:   p.public_key    || '',
					disabled: p.disabled === '1'
				});
			});
			if (peers.length > 0)
				ifaces.push({ name: s['.name'], peers: peers });
		});
		return ifaces;
	},

	// '17:11' today, 'sat26' in the last 7 days, then '12dec'
	_timeLabel: function(date) {
		const part = function(opt) {
			return date.toLocaleDateString('en', opt).toLowerCase();
		};
		const days = Math.round(
			(new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000
		);
		if (days < 1) return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
		if (days < 7) return part({ weekday: 'short' }) + date.getDate();
		return date.getDate() + part({ month: 'short' });
	},

	// When the server was last tried: green if it worked, red if it failed
	_renderLastAttempt: function(peer) {
		const line = this._lastAttempts.find(function(l) {
			return l.startsWith(peer.pubkey + ' ' + peer.host + ' ');
		});
		if (!line) return E('small');

		const [ time, result ] = line.split(' ').slice(-2);
		const date = new Date(time * 1000);
		const ok   = result === 'ok';
		return E('small', {
			'style': 'color:' + (ok ? GREEN : RED),
			'title': date.toLocaleString() + ' - ' + (ok ? _('successful') : _('failed'))
		}, this._timeLabel(date));
	},

	// Data since the tunnel was started, details on mouse over
	_renderTransfer: function(transfer) {
		if (transfer.rx == null) return '-';
		return E('span', {
			'title': _('Data Received') + ': ' + '%1024.2mB'.format(transfer.rx) + '\n' +
				_('Data Transmitted') + ': ' + '%1024.2mB'.format(transfer.tx)
		}, '%1024.2mB'.format(transfer.rx + transfer.tx));
	},

	// navigator.clipboard works only over https, so copy from a hidden field
	_copy: function(text, btn) {
		const field = E('textarea', { 'style': 'position:fixed; opacity:0' }, text);
		document.body.appendChild(field);
		field.select();
		if (document.execCommand('copy')) {
			btn.textContent = '✓';
			setTimeout(function() { btn.textContent = '⧉'; }, 1000);
		}
		field.remove();
	},

	// A short text on the left and a button that copies the full one on the right
	_renderCopy: function(label, text) {
		const self = this;
		return E('div', { 'style': 'display:flex; justify-content:space-between; align-items:center; gap:0.5em' }, [
			label,
			E('button', {
				'class': 'btn cbi-button',
				'title': _('Copy'),
				'click': function(ev) { self._copy(text, ev.currentTarget); }
			}, '⧉')
		]);
	},

	// How the world sees the tunnel, only for the active server
	_renderPublicIp: function(ip, country) {
		if (!ip) return '-';
		return this._renderCopy(E('span', { 'style': 'white-space:nowrap; color:' + GREEN }, [ ip + ', ' + country ]), ip);
	},

	// ── Apply endpoint ────────────────────────────────────────────────────────

	// The progress is shown in the row of the selected server, below its name
	_applyEndpoint: function(ifname, btn) {
		const self = this;
		const selected = document.querySelector(
			'input[name="active_peer_' + ifname + '"]:checked'
		);
		if (!selected) return;

		const row  = selected.closest('tr');
		const cell = row.cells[1];
		const name = cell.firstElementChild;
		const status = cell.lastElementChild;
		const show = function(text, color) {
			status.textContent = text;
			status.style.color = color;
		};
		const reloadAfter = function(seconds) {
			setTimeout(function() { window.location.reload(); }, seconds * 1000);
		};

		btn.disabled = true;
		cell.classList.add('spinning');
		name.style.color = BLUE;
		show(_('trying'), BLUE);

		callApply(ifname, selected.value)
		.then(function(res) {
			if (!res.result)
				throw new Error(res.error || _('Switching failed'));

			if (!res.handshake) {
				// The radio button that was checked when the page was opened
				const prev = row.parentNode.querySelector('input[checked]');
				show(_('no handshake, back to') + ' ' +
					(prev ? prev.closest('tr').cells[1].firstElementChild.textContent : '-'), RED);
				// The old server is restored in the background, this takes about 20 s
				reloadAfter(22);
				return;
			}

			cell.classList.remove('spinning');
			show(_('handshake ok'), GREEN);
			row.parentNode.querySelectorAll('.public-ip').forEach(function(td) {
				dom.content(td, '-');
			});
			dom.content(row.querySelector('.public-ip'),
				self._renderPublicIp(res.wan_ip, res.wan_country));
			reloadAfter(6);
		})
		.catch(function(e) {
			cell.classList.remove('spinning');
			name.style.color = '';
			show('', '');
			btn.disabled = false;
			ui.addNotification(null, E('p', {}, [ e.message || String(e) ]), 'error');
		});
	},

	// ── Delete peer ───────────────────────────────────────────────────────────

	_deletePeer: function(peerName) {
		if (!confirm(_('Delete this endpoint?'))) return;

		callRemovePeer(peerName)
		.then(function(res) {
			if (res && res.error) {
				alert(res.error);
			} else {
				window.location.reload();
			}
		})
		.catch(function(e) {
			alert(_('Error: ') + String(e));
		});
	},

	// ── Add peer ──────────────────────────────────────────────────────────────

	_addPeer: function(ifname, checks) {
		const val = function(id) {
			const el = document.getElementById(id + '_' + ifname);
			return el.value = el.value.trim();
		};

		const desc   = val('ep_desc');
		const host   = val('ep_host');
		const pubkey = val('ep_pubkey');
		const port   = val('ep_port') || '51820';

		// Run all checks, so that every wrong field turns red
		if (checks.filter(function(check) { return !check(); }).length) return;

		callAddPeer(ifname, desc, host, pubkey, port)
		.then(function(res) {
			if (res && res.error) {
				alert(res.error);
			} else {
				window.location.reload();
			}
		})
		.catch(function(e) {
			alert(_('Error: ') + String(e));
		});
	},

	// ── Render ────────────────────────────────────────────────────────────────

	_renderAddForm: function(ifname) {
		const self   = this;
		const checks = [];

		const field = function(id, label, placeholder, hint, type, optional, validate) {
			const input = E('input', {
				'id':          id + '_' + ifname,
				'class':       'cbi-input-text',
				'type':        'text',
				'placeholder': placeholder
			});
			checks.push(ui.addValidator(input, type, optional, validate));

			return E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, label),
				E('div', { 'class': 'cbi-value-field' }, [
					input,
					E('div', { 'class': 'cbi-value-description' }, hint)
				])
			]);
		};

		return E('details', { 'style': 'margin-top:1em' }, [
			E('summary', { 'style': 'cursor:pointer; font-weight:bold' },
				_('+ Add endpoint for ') + ifname),
			E('div', { 'class': 'cbi-section-node', 'style': 'margin-top:0.5em' }, [
				field('ep_desc',   _('Description'), 'Romania Bucharest',
					_('Display name for this endpoint'), 'string'),
				field('ep_host',   _('Host'),        '1.2.3.4',
					_('IP address or hostname of the VPN server'), 'host'),
				field('ep_pubkey', _('Public Key'),  'base64 public key',
					_('WireGuard public key of this server'), 'string', false,
					function(value) {
						return /^[A-Za-z0-9+\/]{43}=$/.test(value) || _('Invalid Base64 key string');
					}),
				field('ep_port',   _('Port'),        '51820',
					_('Leave empty for default 51820'), 'and(port,min(1))', true),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, ''),
					E('div', { 'class': 'cbi-value-field' },
						E('button', {
							'class': 'btn cbi-button cbi-button-add',
							'click': function() { self._addPeer(ifname, checks); }
						}, _('Add'))
					)
				])
			])
		]);
	},

	renderIface: function(iface, transfer) {
		const self = this;

		const table = E('table', { 'class': 'table cbi-section-table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th', 'style': 'width:2em' }, ''),
				E('th', { 'class': 'th', 'style': 'width:16em' }, _('Description')),
				E('th', { 'class': 'th', 'style': 'width:12em; min-width:12em' }, _('Host')),
				E('th', { 'class': 'th', 'style': 'width:4em' }, _('Port')),
				E('th', { 'class': 'th' }, _('Public Key')),
				E('th', { 'class': 'th', 'style': 'width:15em' }, _('Current IP')),
				E('th', { 'class': 'th', 'style': 'width:7em' }, _('Transferred')),
				E('th', { 'class': 'th', 'style': 'width:1%' }, _('Actions'))
			])
		]);

		iface.peers.forEach(function(p) {
			const publicIp = E('span', {}, p.disabled ? '-' : '…');
			if (!p.disabled)
				L.resolveDefault(callGetPublicIp(iface.name), {}).then(function(res) {
					dom.content(publicIp, self._renderPublicIp(res.ip, res.country));
				});

			table.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'style': 'width:2em' },
					E('input', {
						'type':    'radio',
						'name':    'active_peer_' + iface.name,
						'value':   p.name,
						'checked': !p.disabled ? 'checked' : null
					})
				),
				E('td', { 'class': 'td' }, [
					E('span', {}, [ p.desc ]), '\u00a0', self._renderLastAttempt(p),
					E('small', { 'style': 'display:block' })
				]),
				E('td', { 'class': 'td', 'style': 'overflow-wrap:anywhere' }, [ p.host ]),
				E('td', { 'class': 'td' }, [ p.port ]),
				E('td', { 'class': 'td' },
					self._renderCopy(E('small', {}, p.pubkey.substring(0, 20) + '…'), p.pubkey)
				),
				E('td', { 'class': 'td public-ip' }, publicIp),
				E('td', { 'class': 'td' }, p.disabled ? '-' : self._renderTransfer(transfer)),
				E('td', { 'class': 'td', 'title': p.disabled ? null : _('The active endpoint cannot be deleted') },
					E('button', {
						'class': 'btn cbi-button cbi-button-remove',
						'disabled': p.disabled ? null : '',
						'click': function() { self._deletePeer(p.name); }
					}, _('Delete'))
				)
			]));
		});

		const container = E('div', { 'class': 'cbi-section', 'style': 'margin-bottom:2em' });
		container.appendChild(E('h3', {}, iface.name));
		container.appendChild(table);
		container.appendChild(
			E('div', { 'style': 'margin-top:0.8em' },
				E('button', {
					'class': 'btn cbi-button-apply',
					'click': function(ev) { self._applyEndpoint(iface.name, ev.currentTarget); }
				}, _('Switch Endpoint'))
			)
		);
		container.appendChild(self._renderAddForm(iface.name));

		return container;
	},

	render: function([ lastAttempts, transfers ]) {
		this._lastAttempts = lastAttempts;
		const self   = this;
		const ifaces = this.getWgInterfaces();

		if (ifaces.length === 0) {
			return E('div', {}, [
				E('h2', {}, _('WireGuard Endpoints')),
				E('p', { 'class': 'cbi-section-descr' },
					_('No WireGuard interfaces found.'))
			]);
		}

		return E('div', {}, [
			E('h2', {}, _('WireGuard Endpoints')),
			E('p', { 'class': 'cbi-section-descr' },
				_('Select an endpoint and click Switch Endpoint. ' +
				  'PBR will be stopped, interface restarted, then PBR restarted automatically.')),
			...ifaces.map(function(iface, i) { return self.renderIface(iface, transfers[i]); })
		]);
	},

	handleSaveApply: null,
	handleSave:      null,
	handleReset:     null
});
