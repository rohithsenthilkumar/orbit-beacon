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
                    // Get the short commit SHA
                    env.IMAGE_TAG = sh(
                        script: 'git rev-parse --short HEAD',
                        returnStdout: true
                    ).trim()

                    echo "Building images with tag: ${env.IMAGE_TAG}"

                    // Build API image
                    sh """
                        docker build \
                        -t orbit-api:${IMAGE_TAG} \
                            --build-arg GIT_COMMIT=${IMAGE_TAG} \
                            ./services/api
                    """

                    // Build Worker image
                    sh """
                        docker build \
                            -t orbit-worker:${IMAGE_TAG} \
                            ./services/worker
                    """

                    // Build Frontend image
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
                    file(credentialsId: 'orbit-env-file', variable: 'ENV_FILE')
                ]) {
                    sshagent(credentials: ['ec2-deploy-key']) {
                        sh '''
                            set -e
                            set +x

                            HOST="ubuntu@172.31.45.161"
                            DIR="/home/ubuntu/orbit-deploy"
                            OPTS="-o StrictHostKeyChecking=accept-new"

                            # 1. Copy the files to the server
                            ssh $OPTS $HOST "mkdir -p $DIR"
                            scp $OPTS -r docker-compose.yml nginx $HOST:$DIR/
                            scp $OPTS "$ENV_FILE" $HOST:$DIR/.env
                            ssh $OPTS $HOST "chmod 600 $DIR/.env"

                            # 2. Log the server in to Docker Hub
                            printf '%s' "$DH_TOKEN" | ssh $OPTS $HOST "docker login -u '$DH_USER' --password-stdin"

                            # 3. Deploy, verify, and roll back if needed
                            ssh $OPTS $HOST "bash -s -- '$IMAGE_TAG' '$DH_USER'" <<'REMOTE_SCRIPT'
main() {
    set -Eeuo pipefail
    trap 'docker logout || true' EXIT

    cd /home/ubuntu/orbit-deploy
    export DOCKERHUB_USER="$2"
    local new_tag="$1" old_tag
    old_tag=$(cat .last-good-tag)    # stops here if the file is missing
    [ -n "$old_tag" ]                # stops here if the file is empty

    deploy() {    # $1 = image tag, $2 = SHA expected from /version
        export IMAGE_TAG="$1"
        docker compose pull &&
        docker compose up -d --remove-orphans &&
        docker compose exec -T nginx nginx -t &&
        docker compose exec -T nginx nginx -s reload &&
        docker compose up -d --wait --wait-timeout 120 &&
        curl -fsS --max-time 10 \
            --resolve orbitbeacon.duckdns.org:443:127.0.0.1 \
            https://orbitbeacon.duckdns.org/health &&

        curl -fsS --max-time 10 -o /dev/null \
            --resolve orbitbeacon.duckdns.org:443:127.0.0.1 \
            https://orbitbeacon.duckdns.org/ &&

        curl -fsS --max-time 10 \
            --resolve orbitbeacon.duckdns.org:443:127.0.0.1 \
            https://orbitbeacon.duckdns.org/version |
            grep '"commit": *"'"$2"'"
    }

    # For a rollback test, change the second argument to "wrong-sha"
    if deploy "$new_tag" "$new_tag"; then
        echo "$new_tag" > .last-good-tag
        echo "SUCCESS: $new_tag is live."
        exit 0
    fi

    echo "FAILED: $new_tag. Rolling back to $old_tag..."

    if deploy "$old_tag" "$old_tag"; then
        echo "Rollback successful: $old_tag is running."
    else
        echo "CRITICAL: Rollback failed."
        docker compose ps || true
        docker compose logs --tail=50 || true
    fi

    exit 1    # the build fails even if the rollback worked
}

main "$@" </dev/null
REMOTE_SCRIPT
                        '''
                    }
                }
            }
        }






    }

    // L2.10: cleanup that runs after every build, pass or fail
    post {
        always {
            sh '''
                docker logout || true

                # Remove the images made by this build
                if [ -n "$IMAGE_TAG" ]; then
                    docker images --format '{{.Repository}}:{{.Tag}}' |
                        grep "orbit-.*:$IMAGE_TAG$" |
                        xargs -r docker rmi || true
                fi

                # node_modules is created by root inside the lint/test containers
                docker run --rm \
                    -v "$WORKSPACE:/ws" \
                    node:20-alpine \
                    sh -c 'rm -rf /ws/services/*/node_modules /ws/services/frontend/dist' || true
            '''
            deleteDir()
        }
    }
}