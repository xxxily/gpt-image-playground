use serde::Serialize;

#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ProxyError {
    #[error("{message}")]
    BadRequest {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        message: String,
    },
    #[error("{message}")]
    Security {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        message: String,
    },
    #[error("{message}")]
    Network {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        message: String,
    },
    #[error("{message}")]
    Provider {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        message: String,
        status: Option<u16>,
    },
    #[error("{message}")]
    Parse {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        message: String,
    },
}

impl ProxyError {
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::BadRequest {
            code: None,
            message: message.into(),
        }
    }

    pub fn bad_request_code(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::BadRequest {
            code: Some(code.into()),
            message: message.into(),
        }
    }

    pub fn security(message: impl Into<String>) -> Self {
        Self::Security {
            code: None,
            message: message.into(),
        }
    }

    #[allow(dead_code)]
    pub fn security_code(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Security {
            code: Some(code.into()),
            message: message.into(),
        }
    }

    pub fn network(message: impl Into<String>) -> Self {
        Self::Network {
            code: None,
            message: message.into(),
        }
    }

    pub fn provider(message: impl Into<String>, status: Option<u16>) -> Self {
        Self::Provider {
            code: None,
            message: message.into(),
            status,
        }
    }

    pub fn provider_code(
        code: impl Into<String>,
        message: impl Into<String>,
        status: Option<u16>,
    ) -> Self {
        Self::Provider {
            code: Some(code.into()),
            message: message.into(),
            status,
        }
    }

    pub fn parse(message: impl Into<String>) -> Self {
        Self::Parse {
            code: None,
            message: message.into(),
        }
    }

    #[allow(dead_code)]
    pub fn code(&self) -> Option<&str> {
        match self {
            Self::BadRequest { code, .. }
            | Self::Security { code, .. }
            | Self::Network { code, .. }
            | Self::Provider { code, .. }
            | Self::Parse { code, .. } => code.as_deref(),
        }
    }
}
