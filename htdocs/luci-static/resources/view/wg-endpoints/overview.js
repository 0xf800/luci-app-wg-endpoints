'use strict';
'require view';
'require uci';
'require rpc';
'require ui';
'require dom';
'require fs';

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

	// 'sat26' in the last 7 days, then '12dec'
	_dayLabel: function(date) {
		const part = function(opt) {
			return date.toLocaleDateString('en', opt).toLowerCase();
		};
		const days = Math.round(
			(new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000
		);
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
		}, this._dayLabel(date));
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
	_copyKey: function(key, btn) {
		const field = E('textarea', { 'style': 'position:fixed; opacity:0' }, key);
		document.body.appendChild(field);
		field.select();
		if (document.execCommand('copy')) {
			btn.textContent = '✓';
			setTimeout(function() { btn.textContent = '⧉'; }, 1000);
		}
		field.remove();
	},

	// ── Apply endpoint ────────────────────────────────────────────────────────

	// The progress is shown in the row of the selected server, next to its name
	_applyEndpoint: function(ifname, btn) {
		const selected = document.querySelector(
			'input[name="active_peer_' + ifname + '"]:checked'
		);
		if (!selected) return;

		const cell   = selected.closest('tr').cells[1];
		const before = cell.innerHTML;
		const [ name, label ] = cell.children;
		const show = function(text, color) {
			label.textContent = text;
			label.style.color = color;
			label.title = '';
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
				show(_('no handshake, back to') + ' ' + res.prev_desc, RED);
				// The old server is restored in the background, this takes about 20 s
				reloadAfter(22);
				return;
			}

			show(_('handshake ok'), GREEN);
			setTimeout(function() {
				cell.classList.remove('spinning');
				show(res.wan_country
					? _('current ip') + ': ' + res.wan_ip + ', ' + res.wan_country
					: _('country not verified'), GREEN);
				reloadAfter(6);
			}, 2000);
		})
		.catch(function(e) {
			cell.classList.remove('spinning');
			cell.innerHTML = before;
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

	_addPeer: function(ifname) {
		const val = function(id) {
			const el = document.getElementById(id + '_' + ifname);
			return el ? el.value.trim() : '';
		};

		const desc   = val('ep_desc');
		const host   = val('ep_host');
		const pubkey = val('ep_pubkey');
		const port   = val('ep_port') || '51820';

		if (!desc || !host || !pubkey) {
			alert(_('Description, Host and Public Key are required.'));
			return;
		}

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
		const self = this;

		const field = function(id, label, placeholder, hint) {
			return E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, label),
				E('div', { 'class': 'cbi-value-field' }, [
					E('input', {
						'id':          id + '_' + ifname,
						'class':       'cbi-input-text',
						'type':        'text',
						'placeholder': placeholder
					}),
					hint ? E('div', { 'class': 'cbi-value-description' }, hint) : ''
				])
			]);
		};

		return E('details', { 'style': 'margin-top:1em' }, [
			E('summary', { 'style': 'cursor:pointer; font-weight:bold' },
				_('+ Add endpoint for ') + ifname),
			E('div', { 'class': 'cbi-section-node', 'style': 'margin-top:0.5em' }, [
				field('ep_desc',   _('Description'), 'Romania Bucharest',
					_('Display name for this endpoint')),
				field('ep_host',   _('Host'),        '1.2.3.4',
					_('IP address or hostname of the VPN server')),
				field('ep_pubkey', _('Public Key'),  'base64 public key',
					_('WireGuard public key of this server')),
				field('ep_port',   _('Port'),        '51820',
					_('Leave empty for default 51820')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, ''),
					E('div', { 'class': 'cbi-value-field' },
						E('button', {
							'class': 'btn cbi-button cbi-button-add',
							'click': function() { self._addPeer(ifname); }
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
				E('th', { 'class': 'th', 'style': 'width:7em' }, _('Transferred')),
				E('th', { 'class': 'th', 'style': 'width:1%' }, _('Actions'))
			])
		]);

		iface.peers.forEach(function(p) {
			table.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'style': 'width:2em' },
					E('input', {
						'type':    'radio',
						'name':    'active_peer_' + iface.name,
						'value':   p.name,
						'checked': !p.disabled ? 'checked' : null
					})
				),
				E('td', { 'class': 'td' }, [ E('span', {}, [ p.desc ]), '\u00a0', self._renderLastAttempt(p) ]),
				E('td', { 'class': 'td', 'style': 'overflow-wrap:anywhere' }, p.host),
				E('td', { 'class': 'td' }, p.port),
				E('td', { 'class': 'td' },
					E('div', { 'style': 'display:flex; justify-content:space-between; align-items:center' }, [
						E('small', {}, p.pubkey.substring(0, 20) + '…'),
						E('button', {
							'class': 'btn cbi-button',
							'title': _('Copy'),
							'click': function(ev) { self._copyKey(p.pubkey, ev.currentTarget); }
						}, '⧉')
					])
				),
				E('td', { 'class': 'td' }, p.disabled ? '-' : self._renderTransfer(transfer)),
				E('td', { 'class': 'td' },
					E('button', {
						'class': 'btn cbi-button cbi-button-remove',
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
