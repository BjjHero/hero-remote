package com.miremote.app.remote

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Log
import com.miremote.app.BuildConfig
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.UnknownHostException
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Principal
import java.security.PrivateKey
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.security.interfaces.RSAPublicKey
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509KeyManager
import javax.net.ssl.X509TrustManager
import javax.security.auth.x500.X500Principal

internal class TvTls(context: Context) {
    private val pinDirectory = context.noBackupFilesDir

    private val identity by lazy {
        val keyStore = KeyStore.getInstance(ANDROID_KEY_STORE).apply { load(null) }
        if (!keyStore.containsAlias(CLIENT_ALIAS)) {
            val parameters = KeyGenParameterSpec.Builder(CLIENT_ALIAS, KeyProperties.PURPOSE_SIGN)
                .setKeySize(2048)
                // Conscrypt delegates prehashed PKCS#1 and raw PSS signing for opaque keys.
                .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setCertificateSubject(X500Principal("CN=Hero Remote ${UUID.randomUUID()}"))
                .build()
            KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, ANDROID_KEY_STORE)
                .apply { initialize(parameters) }
                .generateKeyPair()
        }
        ClientIdentity(keyStore.getEntry(CLIENT_ALIAS, null) as KeyStore.PrivateKeyEntry)
    }

    fun openPairing(
        host: String, transport: TvTransport, timer: ScheduledExecutorService, resolver: ExecutorService,
    ): SSLSocket {
        val address = resolveTvAddress(resolver, {
            TvRemoteException("TV address lookup timed out. Try the TV's IP address.", "PAIRING_TIMEOUT")
        }) { InetSocketAddress(host, 6467) }
        return open(address, TvTrust(null), transport, timer, pairing = true)
    }

    fun forget(host: String) = pinFile(host).delete()

    fun hasSavedTv(host: String): Boolean = readPin(host)?.size == 32

    fun openRemote(
        host: String, transport: TvTransport, timer: ScheduledExecutorService, resolver: ExecutorService,
    ): SSLSocket {
        val pin = readPin(host) ?: throw TvRemoteException("Pair this TV before connecting", "PAIRING_REQUIRED")
        if (pin.size != 32) throw TvRemoteException("Pair this TV again to refresh its identity", "PAIRING_REQUIRED")
        val address = resolveTvAddress(resolver, {
            TvRemoteException("TV address lookup timed out. Try the TV's IP address.", "REMOTE_DNS_TIMEOUT")
        }) { InetSocketAddress(host, TV_REMOTE_PORT) }
        return open(address, TvTrust(pin), transport, timer, pairing = false)
    }

    private fun readPin(host: String): ByteArray? = try {
        pinFile(host).readFully()
    } catch (_: FileNotFoundException) {
        null
    }

    fun saveTv(host: String, certificate: X509Certificate) {
        val file = pinFile(host)
        val pin = publicKeyPin(certificate)
        val stream = file.startWrite()
        try {
            stream.write(pin)
            // Sync explicitly so an error can reach the bridge before AtomicFile finishes.
            stream.fd.sync()
            file.finishWrite(stream)
        } catch (exception: Exception) {
            file.failWrite(stream)
            throw exception
        }
        if (!MessageDigest.isEqual(file.readFully(), pin)) {
            throw IOException("Could not save the TV identity")
        }
    }

    private fun pinFile(host: String): AtomicFile {
        val hash = sha256(host.toByteArray(Charsets.UTF_8))
        val name = hash.joinToString("") { "%02x".format(it) }
        return AtomicFile(File(pinDirectory, "tv-$name.pin"))
    }

    private fun open(
        address: InetSocketAddress,
        trust: TvTrust,
        transport: TvTransport,
        timer: ScheduledExecutorService,
        pairing: Boolean,
    ): SSLSocket {
        val context = SSLContext.getInstance("TLS").apply {
            init(arrayOf(identity), arrayOf(trust), null)
        }
        if (BuildConfig.DEBUG && !pairing) Log.i(REMOTE_LOG_TAG, "Connecting to remote port 6466")
        withHandshakeDeadline(timer, transport.tcp, 4_000, {
            TvRemoteException(
                "Port ${address.port} did not answer. Check the TV address and Wi-Fi.",
                if (pairing) "PAIRING_TIMEOUT" else "REMOTE_TCP_TIMEOUT",
            )
        }) { transport.tcp.connect(address, 4_000) }
        if (BuildConfig.DEBUG && !pairing) Log.i(REMOTE_LOG_TAG, "TCP port 6466 connected. Starting pinned TLS.")
        if (!pairing) transport.tcp.tcpNoDelay = true
        val socket = transport.wrap(context.socketFactory, address)
        socket.enabledProtocols = socket.supportedProtocols.filter { it in listOf("TLSv1.2", "TLSv1.3") }.toTypedArray()
        socket.soTimeout = 8_000
        withHandshakeDeadline(timer, transport.tcp, 8_000, {
            TvRemoteException(
                "TV TLS handshake timed out on port ${address.port}. Wake the TV and retry.",
                if (pairing) "PAIRING_TIMEOUT" else "REMOTE_TLS_TIMEOUT",
            )
        }) {
            socket.startHandshake()
            requireClientCertificate(socket)
        }
        if (BuildConfig.DEBUG && !pairing) Log.i(REMOTE_LOG_TAG, "Pinned TLS established on port 6466 using the client certificate")
        return socket
    }

    private fun requireClientCertificate(socket: SSLSocket) {
        if (socket.session.localCertificates.isNullOrEmpty()) {
            throw TvRemoteException("TV did not request the client certificate on this port.", "REMOTE_NO_CLIENT_CERT")
        }
    }

    private companion object {
        const val ANDROID_KEY_STORE = "AndroidKeyStore"
        const val CLIENT_ALIAS = "mi-remote-client"
    }
}

internal fun resolveTvAddress(
    resolver: ExecutorService,
    timeout: () -> TvRemoteException,
    lookup: () -> InetSocketAddress,
): InetSocketAddress {
    val task = resolver.submit<InetSocketAddress> { lookup() }
    val address = try {
        task.get(4, TimeUnit.SECONDS)
    } catch (_: TimeoutException) {
        throw timeout()
    } finally {
        task.cancel(true)
    }
    if (address.isUnresolved) throw UnknownHostException()
    return address
}

private class ClientIdentity(private val entry: KeyStore.PrivateKeyEntry) : X509KeyManager {
    override fun chooseClientAlias(
        keyTypes: Array<out String>,
        issuers: Array<out Principal>?,
        socket: Socket?,
    ): String? = ALIAS.takeIf { "RSA" in keyTypes }

    override fun getClientAliases(keyType: String, issuers: Array<out Principal>?): Array<String>? =
        if (keyType == "RSA") arrayOf(ALIAS) else null

    override fun getCertificateChain(alias: String?): Array<X509Certificate>? =
        if (alias == ALIAS) arrayOf(entry.certificate as X509Certificate) else null

    override fun getPrivateKey(alias: String?): PrivateKey? = entry.privateKey.takeIf { alias == ALIAS }

    override fun getServerAliases(keyType: String, issuers: Array<out Principal>?): Array<String>? = null

    override fun chooseServerAlias(keyType: String, issuers: Array<out Principal>?, socket: Socket?): String? = null

    private companion object {
        const val ALIAS = "client"
    }
}

// Pairing bootstraps trust over the TV's displayed code. Every control socket
// pins the RSA public key from that successful pairing before sending messages.
internal class TvTrust(private val pin: ByteArray?) : X509TrustManager {
    override fun checkServerTrusted(chain: Array<out X509Certificate>, authType: String) {
        val certificate = chain.firstOrNull() ?: throw CertificateException("TV certificate is missing")
        if (certificate.publicKey !is RSAPublicKey) throw CertificateException("TV certificate must use RSA")
        if (pin != null && !MessageDigest.isEqual(pin, publicKeyPin(certificate))) {
            throw TvIdentityChanged()
        }
    }

    override fun checkClientTrusted(chain: Array<out X509Certificate>, authType: String) {
        throw CertificateException("TV connection is client-only")
    }

    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

internal class TvIdentityChanged : CertificateException("TV identity changed")

internal class TvRemoteException(message: String, val code: String) : IOException(message)

internal const val REMOTE_LOG_TAG = "MiRemote"

// Some servers reject the client certificate on the first post-handshake read.
internal fun tvRejectedClientCertificate(error: Throwable): Boolean =
    generateSequence(error) { it.cause }.filterIsInstance<SSLException>().any { alert ->
        val description = alert.message.orEmpty().lowercase().replace(' ', '_')
        "alert" in description && listOf(
            "bad_certificate", "certificate_required", "unknown_ca", "certificate_expired",
            "certificate_unknown", "certificate_revoked",
        ).any { it in description }
    }

internal fun publicKeyPin(certificate: X509Certificate): ByteArray = sha256(certificate.publicKey.encoded)

private fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)
