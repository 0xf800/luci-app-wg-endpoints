include $(TOPDIR)/rules.mk

PKG_LICENSE:=GPL-3.0-only

LUCI_TITLE:=WireGuard Endpoint Switcher
LUCI_MAINTAINER:=Vassil Pandev
LUCI_URL:=https://github.com/0xf800/luci-app-wg-endpoints
LUCI_DEPENDS:=+luci-base +wireguard-tools +curl +jsonfilter

PKG_VERSION:=1.0.0
PKG_RELEASE:=12

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
