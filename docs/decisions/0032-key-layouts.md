# 0032: Two key layouts, because WASD and A for attack collide

**Status:** accepted, 2027-01-01

The brief asks for WASD camera movement and for classic strategy keys. Both need A and S.

**Decision.** Two presets. *Explorer*, the default, moves the camera with WASD and orders with F, T, H, X, G and Z.
*Commander* moves with the arrows and orders with A, P, H and S. Every key can be changed. Bindings store the position of
a key (`KeyboardEvent.code`), so they work on Arabic and AZERTY keyboards. The approved design gives F1 to F4 to the four
lord panels, so the performance display sits on Shift+F3.

Escape peels one layer at a time: pending click, window, selection, then the menu. Touch has a confirm button for
placement, long press for orders, two fingers for camera and zoom.
