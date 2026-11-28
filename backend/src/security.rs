//! Uplink authentication: HMAC-SHA256 (truncated to 8 bytes) + monotonic frame counter.
//!
//! Mirrors `contracts/schemas/signed_node_message.schema.json` (≤ 16-byte LoRa payload, 8-byte
//! MAC). The MAC covers `node_id ‖ 0x00 ‖ frame_counter (u32 LE) ‖ payload`, so a payload cannot be
//! moved to another node or counter. The counter must strictly increase per node; anything at or
//! below the last *accepted* counter is a replay. The MAC is checked first, so a forged message can
//! never advance the counter (no denial-of-service by counter burning).
//!
//! Keys: a fleet master key from `ORBWEAVER_FLEET_KEY_HEX` (64 hex chars) or, by default, a fresh
//! random key per backend run (nothing secret is ever committed — Guardrail 4). Per-node keys are
//! derived as `HMAC(master, "orbweaver/node-key/v1" ‖ node_id)`.
//!
//! In the demo the LoRa transport is simulated (`HYPOTHETICAL`); the cryptographic verification is
//! real.

use std::collections::HashMap;

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hmac::{Hmac, Mac};
use orbweaver_contracts::{
    Provenance, SecurityEvent, SecurityEventKind, SignedNodeMessage, MAX_LORA_PAYLOAD_BYTES,
    TRUNCATED_MAC_BYTES,
};
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

pub const FLEET_KEY_ENV: &str = "ORBWEAVER_FLEET_KEY_HEX";
pub const TRANSPORT_LABEL: &str = "Transport simulat prin USB; în producție: LoRa / IoT satelitar";

#[derive(Clone)]
pub struct Keyring {
    master: [u8; 32],
}

impl std::fmt::Debug for Keyring {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Keyring(<redacted>)")
    }
}

impl Keyring {
    pub fn from_master(master: [u8; 32]) -> Self {
        Self { master }
    }

    /// Fleet key from the environment, else a random per-run key.
    pub fn from_env_or_random() -> Self {
        if let Ok(hex) = std::env::var(FLEET_KEY_ENV) {
            match parse_hex_32(hex.trim()) {
                Some(master) => return Self { master },
                None => tracing::warn!("{FLEET_KEY_ENV} must be 64 hex chars; using random key"),
            }
        }
        let mut master = [0u8; 32];
        getrandom::fill(&mut master).expect("OS RNG unavailable");
        Self { master }
    }

    fn node_key(&self, node_id: &str) -> [u8; 32] {
        let mut mac = HmacSha256::new_from_slice(&self.master).expect("any key length");
        mac.update(b"orbweaver/node-key/v1");
        mac.update(node_id.as_bytes());
        mac.finalize().into_bytes().into()
    }

    fn mac(&self, node_id: &str, frame_counter: u32, payload: &[u8]) -> HmacSha256 {
        let mut mac = HmacSha256::new_from_slice(&self.node_key(node_id)).expect("any key length");
        mac.update(node_id.as_bytes());
        mac.update(&[0x00]);
        mac.update(&frame_counter.to_le_bytes());
        mac.update(payload);
        mac
    }

    /// Sign `payload` as `node_id` (what the node firmware would do).
    pub fn sign(&self, node_id: &str, frame_counter: u32, payload: &[u8]) -> SignedNodeMessage {
        assert!(payload.len() <= MAX_LORA_PAYLOAD_BYTES);
        let tag = self
            .mac(node_id, frame_counter, payload)
            .finalize()
            .into_bytes();
        SignedNodeMessage {
            node_id: node_id.to_string(),
            frame_counter,
            payload_b64: B64.encode(payload),
            mac_b64: B64.encode(&tag[..TRUNCATED_MAC_BYTES]),
            provenance: Provenance::Hypothetical,
            ui_label: Some(TRANSPORT_LABEL.to_string()),
        }
    }
}

fn parse_hex_32(s: &str) -> Option<[u8; 32]> {
    if s.len() != 64 {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(s.get(2 * i..2 * i + 2)?, 16).ok()?;
    }
    Some(out)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VerifyError {
    /// Fails the frozen contract (`SignedNodeMessage::validate`).
    Malformed(String),
    SignatureInvalid,
    Replay {
        frame_counter: u32,
        last_accepted: u32,
    },
}

impl VerifyError {
    pub fn kind(&self) -> SecurityEventKind {
        match self {
            VerifyError::Replay { .. } => SecurityEventKind::ReplayRejected,
            _ => SecurityEventKind::SignatureInvalid,
        }
    }

    pub fn detail(&self, node_id: &str, frame_counter: u32) -> String {
        match self {
            VerifyError::Malformed(e) => {
                format!("Uplink from {node_id} rejected: malformed message ({e}).")
            }
            VerifyError::SignatureInvalid => format!(
                "Uplink from {node_id} (frame_counter {frame_counter}) rejected: invalid 8-byte HMAC-SHA256."
            ),
            VerifyError::Replay {
                frame_counter,
                last_accepted,
            } => format!(
                "Uplink from {node_id} rejected as replay: frame_counter {frame_counter} ≤ last accepted {last_accepted}."
            ),
        }
    }
}

/// Gateway-side verifier with per-node anti-replay state.
#[derive(Debug)]
pub struct Verifier {
    keyring: Keyring,
    last_counter: HashMap<String, u32>,
}

impl Verifier {
    pub fn new(keyring: Keyring) -> Self {
        Self {
            keyring,
            last_counter: HashMap::new(),
        }
    }

    pub fn last_accepted(&self, node_id: &str) -> Option<u32> {
        self.last_counter.get(node_id).copied()
    }

    /// Verify and, on success, consume the counter. Returns the authenticated payload.
    pub fn verify(&mut self, msg: &SignedNodeMessage) -> Result<Vec<u8>, VerifyError> {
        msg.validate()
            .map_err(|e| VerifyError::Malformed(e.to_string()))?;
        let payload = B64
            .decode(&msg.payload_b64)
            .map_err(|e| VerifyError::Malformed(e.to_string()))?;
        let tag = B64
            .decode(&msg.mac_b64)
            .map_err(|e| VerifyError::Malformed(e.to_string()))?;
        self.keyring
            .mac(&msg.node_id, msg.frame_counter, &payload)
            .verify_truncated_left(&tag)
            .map_err(|_| VerifyError::SignatureInvalid)?;
        if let Some(&last) = self.last_counter.get(&msg.node_id) {
            if msg.frame_counter <= last {
                return Err(VerifyError::Replay {
                    frame_counter: msg.frame_counter,
                    last_accepted: last,
                });
            }
        }
        self.last_counter
            .insert(msg.node_id.clone(), msg.frame_counter);
        Ok(payload)
    }
}

/// Simulated LoRa uplink gateway used by the demo-injection endpoint.
#[derive(Debug)]
pub struct UplinkGateway {
    keyring: Keyring,
    verifier: Verifier,
    next_counter: HashMap<String, u32>,
    event_counter: u64,
}

impl UplinkGateway {
    pub fn new(keyring: Keyring) -> Self {
        Self {
            verifier: Verifier::new(keyring.clone()),
            keyring,
            next_counter: HashMap::new(),
            event_counter: 0,
        }
    }

    pub fn verifier(&self) -> &Verifier {
        &self.verifier
    }

    /// A genuine node signs a 16-byte heartbeat with its next counter.
    pub fn genuine_uplink(&mut self, node_id: &str) -> SignedNodeMessage {
        let counter = self.next_counter.entry(node_id.to_string()).or_insert(1);
        let c = *counter;
        *counter += 1;
        let mut payload = [0u8; MAX_LORA_PAYLOAD_BYTES];
        payload[..4].copy_from_slice(&c.to_le_bytes());
        payload[4] = 0x01; // heartbeat type
        self.keyring.sign(node_id, c, &payload)
    }

    /// Submit a message; every rejection becomes a `SecurityEvent`.
    pub fn submit(
        &mut self,
        msg: &SignedNodeMessage,
        ts: &str,
    ) -> Result<Vec<u8>, Box<SecurityEvent>> {
        self.verifier.verify(msg).map_err(|err| {
            self.event_counter += 1;
            Box::new(SecurityEvent {
                event_id: format!("SEC-UPL-{:06}", self.event_counter),
                kind: err.kind(),
                node_id: Some(msg.node_id.clone()),
                ts: ts.to_string(),
                detail: err.detail(&msg.node_id, msg.frame_counter),
                provenance: Provenance::Hypothetical,
                ui_label: Some(TRANSPORT_LABEL.to_string()),
            })
        })
    }

    /// Attacker without the key: plausible next counter, payload tampered, MAC guessed.
    pub fn inject_forged(&mut self, node_id: &str, ts: &str) -> SecurityEvent {
        let mut msg = self.genuine_uplink(node_id);
        let mut payload = B64.decode(&msg.payload_b64).expect("own encoding");
        payload[5] ^= 0xFF; // e.g. flip a "tamper" / "status" byte
        msg.payload_b64 = B64.encode(&payload);
        *self
            .submit(&msg, ts)
            .expect_err("tampered payload must fail the MAC")
    }

    /// Record a genuine uplink (accepted), then replay it byte-for-byte.
    pub fn inject_replay(&mut self, node_id: &str, ts: &str) -> SecurityEvent {
        let msg = self.genuine_uplink(node_id);
        if let Err(ev) = self.submit(&msg, ts) {
            return *ev;
        }
        *self
            .submit(&msg, ts)
            .expect_err("identical counter must be rejected as replay")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keyring() -> Keyring {
        Keyring::from_master([7u8; 32])
    }

    #[test]
    fn hmac_sha256_matches_rfc4231_case_2() {
        let mut mac = HmacSha256::new_from_slice(b"Jefe").unwrap();
        mac.update(b"what do ya want for nothing?");
        let out = mac.finalize().into_bytes();
        assert_eq!(out[..8], [0x5b, 0xdc, 0xc1, 0x46, 0xbf, 0x60, 0x75, 0x4e]);
    }

    #[test]
    fn genuine_message_is_contract_valid_and_accepted_once() {
        let k = keyring();
        let msg = k.sign("N03", 42, &[1, 2, 3, 4]);
        msg.validate().unwrap();
        assert_eq!(B64.decode(&msg.mac_b64).unwrap().len(), TRUNCATED_MAC_BYTES);
        let mut v = Verifier::new(k);
        assert_eq!(v.verify(&msg).unwrap(), vec![1, 2, 3, 4]);
        assert_eq!(
            v.verify(&msg),
            Err(VerifyError::Replay {
                frame_counter: 42,
                last_accepted: 42
            })
        );
        // Older counter is also a replay; newer is fine.
        assert!(matches!(
            v.verify(&keyring().sign("N03", 41, &[9])),
            Err(VerifyError::Replay { .. })
        ));
        assert!(v.verify(&keyring().sign("N03", 43, &[9])).is_ok());
    }

    #[test]
    fn mac_binds_node_counter_and_payload() {
        let k = keyring();
        let mut v = Verifier::new(k.clone());
        let mut moved = k.sign("N03", 5, &[1]);
        moved.node_id = "N04".to_string();
        assert_eq!(v.verify(&moved), Err(VerifyError::SignatureInvalid));

        let mut bumped = k.sign("N03", 5, &[1]);
        bumped.frame_counter = 6;
        assert_eq!(v.verify(&bumped), Err(VerifyError::SignatureInvalid));

        let wrong_key = Keyring::from_master([8u8; 32]).sign("N03", 5, &[1]);
        assert_eq!(v.verify(&wrong_key), Err(VerifyError::SignatureInvalid));
    }

    #[test]
    fn forged_message_does_not_burn_the_counter() {
        let k = keyring();
        let mut v = Verifier::new(k.clone());
        let mut forged = k.sign("N03", 1_000, &[1]);
        forged.mac_b64 = B64.encode([0u8; 8]);
        assert_eq!(v.verify(&forged), Err(VerifyError::SignatureInvalid));
        assert_eq!(v.last_accepted("N03"), None);
        assert!(v.verify(&k.sign("N03", 1, &[1])).is_ok());
    }

    #[test]
    fn malformed_messages_fail_contract_validation() {
        let mut v = Verifier::new(keyring());
        let mut long = keyring().sign("N03", 1, &[0; 16]);
        long.payload_b64 = B64.encode([0u8; 17]);
        assert!(matches!(v.verify(&long), Err(VerifyError::Malformed(_))));
        let mut short_mac = keyring().sign("N03", 1, &[0; 4]);
        short_mac.mac_b64 = B64.encode([0u8; 4]);
        assert!(matches!(
            v.verify(&short_mac),
            Err(VerifyError::Malformed(_))
        ));
    }

    #[test]
    fn gateway_injections_produce_the_right_security_events() {
        let mut g = UplinkGateway::new(keyring());
        let ts = "2026-11-28T21:15:00.000Z";
        let first = g.genuine_uplink("N03");
        assert!(g.submit(&first, ts).is_ok());

        let forged = g.inject_forged("N03", ts);
        assert_eq!(forged.kind, SecurityEventKind::SignatureInvalid);
        assert_eq!(forged.provenance, Provenance::Hypothetical);
        let replay = g.inject_replay("N03", ts);
        assert_eq!(replay.kind, SecurityEventKind::ReplayRejected);
        assert!(replay.detail.contains("replay"));
        assert_ne!(forged.event_id, replay.event_id);
        // The forged attempt used counter 2 but did not consume it; replay test used 3.
        assert_eq!(g.verifier().last_accepted("N03"), Some(3));
    }

    #[test]
    fn parses_fleet_key_hex() {
        assert_eq!(parse_hex_32(&"ab".repeat(32)), Some([0xab; 32]));
        assert_eq!(parse_hex_32("abc"), None);
        assert_eq!(parse_hex_32(&"zz".repeat(32)), None);
        assert_eq!(format!("{:?}", keyring()), "Keyring(<redacted>)");
    }
}
