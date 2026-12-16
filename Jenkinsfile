pipeline {
    agent any

    // L2.1: start the pipeline on a GitHub push
    triggers {
        githubPush()
    }

    options {
        timestamps()
        timeout(time: 20, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
    }

    stages {
        stage('Checkout Verification') {
            steps {
                echo 'Beacon repository checked out successfully!'
                sh 'pwd'
                sh 'git rev-parse --short HEAD'
                sh 'ls -la'
            }
        }

        stage('Environment Verification') {
            steps {
                sh 'whoami'
                sh 'git --version'
                sh 'docker --version'
            }
        }

        stage('Lint and Test') {
            steps {
                script {
                    def services = ['api', 'worker', 'frontend']

                    for (service in services) {
                        stage("${service.capitalize()} Checks") {
                            sh """
                                docker run --rm \
                                  -v "\$WORKSPACE/services/${service}:/app" \
                                  -w /app \
                                  node:20-alpine \
                                  sh -c 'npm ci && npm run lint && npm test'
                            """
                        }
                    }
                }
            }
        }

        stage('Secret Scan') {
            steps {
                echo 'Scanning repository for exposed secrets...'

                sh '''
                    docker run --rm \
                      -v "$WORKSPACE:/repo:ro" \
                      ghcr.io/gitleaks/gitleaks:v8.30.1 \
                      detect \
                      --source=/repo \
                      --redact \
                      --no-banner \
                      --timeout=120
                '''
            }
        }

        stage('Build Docker Images') {
            steps {
                script {
                    env.IMAGE_TAG = sh(
                        script: 'git rev-parse --short HEAD',
                        returnStdout: true
                    ).trim()

                    env.BUILD_TIME = sh(
                        script: 'date -u +%Y-%m-%dT%H:%M:%SZ',
                        returnStdout: true
                    ).trim()

                    echo "Building images with tag: ${env.IMAGE_TAG} (buildTime: ${env.BUILD_TIME})"

                    sh """
                        docker build \
                            -t orbit-api:${IMAGE_TAG} \
                            --build-arg GIT_COMMIT=${IMAGE_TAG} \
                            --build-arg BUILD_TIME=${BUILD_TIME} \
                            --build-arg GITHUB_USER=rohithsenthilkumar \
                            ./services/api
                    """

                    sh """
                        docker build \
                            -t orbit-worker:${IMAGE_TAG} \
                            ./services/worker
                    """

                    sh """
                        docker build \
                            -t orbit-frontend:${IMAGE_TAG} \
                            ./services/frontend
                    """
                }
            }
        }

        stage('Trivy Image Scan') {
            steps {
                script {
                    def images = ['api', 'worker', 'frontend']

                    for (service in images) {
                        sh """
                            trivy --config "" image \
                                --ignorefile /dev/null \
                                --scanners vuln \
                                --severity HIGH,CRITICAL \
                                --exit-code 1 \
                                orbit-${service}:${IMAGE_TAG}
                        """
                    }
                }
            }
        }

        stage('Push Images to Docker Hub') {
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'dockerhub-credentials',
                        usernameVariable: 'DOCKERHUB_USER',
                        passwordVariable: 'DOCKERHUB_TOKEN'
                    )
                ]) {
                    sh '''
                        set -e
                        set +x

                        echo "$DOCKERHUB_TOKEN" | docker login \
                            -u "$DOCKERHUB_USER" \
                            --password-stdin

                        for service in api worker frontend; do
                            docker tag \
                                "orbit-${service}:${IMAGE_TAG}" \
                                "$DOCKERHUB_USER/orbit-${service}:${IMAGE_TAG}"

                            docker push \
                                "$DOCKERHUB_USER/orbit-${service}:${IMAGE_TAG}"
                        done

                        docker logout
                    '''
                }
            }
        }

        stage('Deploy to EC2') {
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'dockerhub-credentials',
                        usernameVariable: 'DH_USER',
                        passwordVariable: 'DH_TOKEN'
                    ),
                    file(
                        credentialsId: 'orbit-env-file',
                        variable: 'ENV_FILE'
                    )
                ]) {
                    sshagent(credentials: ['ec2-deploy-key']) {
                        sh '''
                            set -e
                            set +x

                            HOST="ubuntu@172.31.45.161"
                            DIR="/home/ubuntu/orbit-deploy"
                            OPTS="-o StrictHostKeyChecking=accept-new"

                            # 1. Copy deployment files
                            ssh $OPTS $HOST "mkdir -p $DIR"
                            scp $OPTS -r docker-compose.yml nginx $HOST:$DIR/
                            scp $OPTS "$ENV_FILE" $HOST:$DIR/.env
                            ssh $OPTS $HOST "chmod 600 $DIR/.env"

                            # 2. Authenticate with Docker Hub on EC2
                            printf '%s' "$DH_TOKEN" | ssh $OPTS $HOST \
                                "docker login -u '$DH_USER' --password-stdin"

                            # 3. Deploy, verify and rollback if required
                            ssh $OPTS $HOST "bash -s -- '$IMAGE_TAG' '$DH_USER'" <<'REMOTE_SCRIPT'

main() {
    set -Eeuo pipefail

    trap 'docker logout || true' EXIT

    cd /home/ubuntu/orbit-deploy

    export DOCKERHUB_USER="$2"

    local new_tag="$1"
    local old_tag

    old_tag=$(cat .last-good-tag)
    [ -n "$old_tag" ]

    deploy() {
        # $1 = image tag
        # $2 = expected commit SHA

        export IMAGE_TAG="$1"

        docker compose pull &&
        docker compose up -d --remove-orphans &&
        docker compose exec -T nginx nginx -t &&
        docker compose exec -T nginx nginx -s reload &&
        docker compose up -d --wait --wait-timeout 120 postgres redis api worker frontend nginx &&

        # HTTPS health check
        curl -fsS --max-time 10 \
            --resolve orbitbeacon.duckdns.org:443:127.0.0.1 \
            https://orbitbeacon.duckdns.org/health &&

        # HTTPS frontend check
        curl -fsS --max-time 10 -o /dev/null \
            --resolve orbitbeacon.duckdns.org:443:127.0.0.1 \
            https://orbitbeacon.duckdns.org/ &&

        # HTTPS version and commit verification
        local version_json
        version_json=$(curl -fsS --max-time 10 \
            --resolve orbitbeacon.duckdns.org:443:127.0.0.1 \
            https://orbitbeacon.duckdns.org/version) &&
        echo "Version response: $version_json" &&
        case "$version_json" in
            *'"commit":"'"$2"'"'*) ;;
            *) return 1 ;;
        esac
    }

    # Deploy new version
    if deploy "$new_tag" "$new_tag"; then
        echo "$new_tag" > .last-good-tag
        echo "SUCCESS: $new_tag is live."
        exit 0
    fi

    # Deployment failed: rollback
    echo "FAILED: $new_tag. Rolling back to $old_tag..."

    if deploy "$old_tag" "$old_tag"; then
        echo "Rollback successful: $old_tag is running."
    else
        echo "CRITICAL: Rollback failed."
        docker compose ps || true
        docker compose logs --tail=50 || true
    fi

    exit 1
}

main "$@" </dev/null

REMOTE_SCRIPT
                        '''
                    }
                }
            }
        }
    }

    // L2.10: cleanup after every build
    post {
        always {
            sh '''
                docker logout || true

                # Remove images created by this build
                if [ -n "$IMAGE_TAG" ]; then
                    docker images --format '{{.Repository}}:{{.Tag}}' |
                        grep "orbit-.*:$IMAGE_TAG$" |
                        xargs -r docker rmi || true
                fi

                # Remove root-owned files created by test containers
                docker run --rm \
                    -v "$WORKSPACE:/ws" \
                    node:20-alpine \
                    sh -c 'rm -rf /ws/services/*/node_modules /ws/services/frontend/dist' || true
            '''

            deleteDir()
        }
    }
}
